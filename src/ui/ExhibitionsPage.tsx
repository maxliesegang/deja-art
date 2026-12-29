import { CaretRightIcon, MagnifyingGlassIcon, NavigationArrowIcon } from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { Button } from "react-aria-components";
import { MAX_RECENT_CITIES, NEARBY_RADII_KM } from "../config";
import { rankMatches } from "../domain/exhibitions";
import type { Position } from "../domain/geo";
import { currentPosition, type LocationError } from "../services/device";
import { recentCities } from "../storage/db";
import { fetchNearbyVenues, searchEverything, type NearbyVenue, type SearchResults } from "../wikidata/api";
import { Loading, Notice, PageHead, PlaceRow, SearchInput, SectionTitle } from "./components";
import { useApp } from "./context";
import { ExhibitionRows } from "./ExhibitionList";
import { useLive, useTask } from "./hooks";
import { paths } from "./router";

export function ExhibitionsPage() {
  const { t, lang, format } = useApp();
  const [input, setInput] = useState("");
  const [searched, setSearched] = useState("");
  const [nearby, setNearby] = useState(false);
  const { task, start, reset } = useTask<SearchResults>();
  const finder = useRef<HTMLDivElement>(null);

  const run = (query: string) => {
    setSearched(query);
    void start(() => searchEverything(query, lang));
  };
  const submit = () => {
    const field = finder.current?.querySelector("input");
    if (!input.trim()) return field?.focus();
    // Closes the keyboard on phones, so that it does not cover the results.
    if (matchMedia("(pointer: coarse)").matches) field?.blur();
    run(input.trim());
  };
  const change = (value: string) => {
    setInput(value);
    // An empty field leads back to the shortcuts.
    if (!value) reset();
  };

  return (
    <>
      <div hidden={nearby}>
        <PageHead tone="brand" title={t.exhibitions.title}>
          <div className="finder" ref={finder}>
            <SearchInput label={t.exhibitions.field} value={input} onChange={change} onSubmit={submit} />
            <Button className="button primary" aria-label={t.exhibitions.search} onPress={submit}>
              <MagnifyingGlassIcon size={24} weight="bold" aria-hidden="true" />
            </Button>
          </div>
        </PageHead>
        <div className="content">
          {task.state === "idle" && <Shortcuts onNearby={() => setNearby(true)} />}
          {task.state === "running" && <Loading>{t.exhibitions.searching}</Loading>}
          {task.state === "failed" && (
            <Notice tone="error" onRetry={() => run(searched)}>{format.error(task.error)}</Notice>
          )}
          {task.state === "done" && (
            <Results key={searched} query={searched} results={task.value} onRetry={() => run(searched)} />
          )}
        </div>
      </div>
      {/* Kept mounted, so results survive opening a museum and coming back. */}
      <div hidden={!nearby}>
        <PageHead tone="brand" title={t.nearby.title} back={() => setNearby(false)} />
        <div className="content"><Nearby /></div>
      </div>
    </>
  );
}

function Shortcuts({ onNearby }: { onNearby: () => void }) {
  const { t, format } = useApp();
  const cities = useLive(() => recentCities(MAX_RECENT_CITIES), "recent");
  return (
    <>
      <Button className="row" onPress={onNearby}>
        <NavigationArrowIcon size={24} aria-hidden="true" />
        <span className="row-title">{t.nearby.title}</span>
        <CaretRightIcon size={20} aria-hidden="true" />
      </Button>
      {cities && cities.length > 0 && (
        <section>
          <SectionTitle>{t.exhibitions.recent}</SectionTitle>
          <ul className="rows">
            {cities.map((city) => (
              <li key={city.key}><PlaceRow icon href={paths.place("city", city.id)} title={format.name(city)} /></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Results({ query, results, onRetry }: { query: string; results: SearchResults; onRetry: () => void }) {
  const { t, format } = useApp();
  const { cities, museums, exhibitions, similar, error } = results;
  const ranked = rankMatches(exhibitions, query);
  const { direct, other } = similar ? { direct: [...ranked.direct, ...ranked.other], other: [] } : ranked;
  const nothing = cities.length + museums.length + exhibitions.length === 0;
  return (
    <>
      <p className="visually-hidden" role="status">
        {!nothing && t.exhibitions.summary(cities.length + museums.length, exhibitions.length)}
      </p>
      {error !== null && <Notice tone="error" onRetry={onRetry}>{t.exhibitions.incomplete} {format.error(error)}</Notice>}
      {nothing && error === null && <p className="lead" role="status">{t.exhibitions.none(query)}</p>}
      {similar && !nothing && <p className="lead">{t.exhibitions.similar(query)}</p>}
      {cities.length + museums.length > 0 && (
        <section>
          <SectionTitle count={cities.length + museums.length}>{t.exhibitions.places}</SectionTitle>
          <ul className="rows">
            {cities.map((city) => (
              <li key={city.id}>
                <PlaceRow
                  icon
                  href={paths.place("city", city.id)}
                  title={t.exhibitions.allIn(format.name(city))}
                  detail={city.description}
                />
              </li>
            ))}
            {museums.map((museum) => (
              <li key={museum.id}>
                <PlaceRow
                  href={paths.place("museum", museum.id)}
                  title={format.name(museum)}
                  detail={t.nearby.count(museum.exhibitionCount)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {direct.length > 0 && (
        <section>
          <SectionTitle count={direct.length}>{t.nav.exhibitions}</SectionTitle>
          <ExhibitionRows items={direct} />
        </section>
      )}
      {other.length > 0 && (
        <section>
          <SectionTitle>{t.exhibitions.related}</SectionTitle>
          <p className="muted">{t.exhibitions.relatedText(query)}</p>
          <ExhibitionRows items={other} />
        </section>
      )}
    </>
  );
}

function Nearby() {
  const { t, format } = useApp();
  const [radius, setRadius] = useState<number>(NEARBY_RADII_KM[0]);
  const [locationError, setLocationError] = useState<LocationError | null>(null);
  const { task, start, reset } = useTask<NearbyVenue[]>();

  const locate = (km: number) => {
    setRadius(km);
    setLocationError(null);
    void start(async () => {
      let position: Position;
      try {
        position = await currentPosition();
      } catch (reason) {
        setLocationError(reason as LocationError);
        reset();
        return [];
      }
      return fetchNearbyVenues(position, km);
    });
  };

  if (task.state === "idle") {
    return (
      <>
        {locationError && <Notice tone="error">{t.nearby[locationError]}</Notice>}
        <p>{t.nearby.explain}</p>
        <Button className="button primary" onPress={() => locate(radius)}>{t.nearby.use}</Button>
      </>
    );
  }
  if (task.state === "running") return <Loading>{t.nearby.locating}</Loading>;
  if (task.state === "failed") {
    return <Notice tone="error" onRetry={() => locate(radius)}>{format.error(task.error)}</Notice>;
  }
  const venues = task.value;
  const wider = NEARBY_RADII_KM.find((km) => km > radius);
  return (
    <section>
      {venues.length === 0 ? <p>{t.nearby.none(radius)}</p> : <SectionTitle>{t.nearby.within(radius)}</SectionTitle>}
      <ul className="rows">
        {venues.map((venue) => (
          <li key={venue.id}>
            <PlaceRow
              href={paths.place("museum", venue.id)}
              title={format.name(venue)}
              detail={t.nearby.count(venue.exhibitionCount)}
              end={<strong className="distance">{format.distance(venue.distanceKm)}</strong>}
            />
          </li>
        ))}
      </ul>
      {wider && <Button className="button" onPress={() => locate(wider)}>{t.nearby.wider(wider)}</Button>}
    </section>
  );
}
