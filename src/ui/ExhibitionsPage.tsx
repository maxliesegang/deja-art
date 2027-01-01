import { CaretRightIcon, MagnifyingGlassIcon, NavigationArrowIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Button } from "react-aria-components";
import { MAX_RECENT_CITIES } from "../config";
import { mayHaveOpened, rankMatches } from "../domain/exhibitions";
import type { ExhibitionBase } from "../domain/types";
import { recentCities } from "../storage/db";
import { searchEverything, type SearchResults } from "../wikidata/api";
import { CollectBar, CollectRows } from "./Collect";
import { Loading, MoreList, Notice, PageHead, PlaceRow, SearchInput, SectionTitle } from "./components";
import { useApp } from "./context";
import { ExhibitionRows } from "./ExhibitionList";
import { useLive, useTask, useToday } from "./hooks";
import { paths } from "./router";

/** Finds exhibitions, either to open one or, with `collect`, to tick off those already visited. */
export function ExhibitionsPage({ asked = null, collect }: {
  /** A search brought along from the start page; a new object starts it again. */
  asked?: { query: string } | null;
  /** Where to go when done. */
  collect?: string;
}) {
  const { t, lang, format } = useApp();
  const [input, setInput] = useState("");
  const [searched, setSearched] = useState("");
  const { task, start, reset } = useTask<SearchResults>();
  const finder = useRef<HTMLDivElement>(null);

  const run = (query: string) => {
    setSearched(query);
    void start(() => searchEverything(query, lang));
  };
  useEffect(() => {
    if (!asked) return;
    setInput(asked.query);
    run(asked.query);
  }, [asked]);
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
      <PageHead back tone="brand" title={collect ? t.collect.title : t.exhibitions.title}>
        {collect && <p>{t.collect.intro}</p>}
        <div className="finder" ref={finder}>
          <SearchInput label={t.exhibitions.field} value={input} onChange={change} onSubmit={submit} />
          <Button className="button primary" aria-label={t.exhibitions.search} onPress={submit}>
            <MagnifyingGlassIcon size={24} weight="bold" aria-hidden="true" />
          </Button>
        </div>
      </PageHead>
      <div className="content">
        {task.state === "idle" && (collect ? <CollectShortcuts /> : <Shortcuts />)}
        {task.state === "running" && <Loading>{t.exhibitions.searching}</Loading>}
        {task.state === "failed" && (
          <Notice tone="error" onRetry={() => run(searched)}>{format.error(task.error)}</Notice>
        )}
        {task.state === "done" && (
          <Results key={searched} collect={collect !== undefined} query={searched} results={task.value} onRetry={() => run(searched)} />
        )}
      </div>
      {collect && <CollectBar done={collect} />}
    </>
  );
}

/** Museums nearby appear right here, so that nobody leaves the page before having added something. */
function CollectShortcuts() {
  const { t, format, nearby: { task, radius, locationError, locate } } = useApp();
  if (task.state === "running") return <Loading>{t.nearby.locating}</Loading>;
  return (
    <>
      {locationError && <Notice tone="error">{t.nearby[locationError]}</Notice>}
      {task.state === "failed" && <Notice tone="error" onRetry={() => locate(radius)}>{format.error(task.error)}</Notice>}
      {task.state === "done" && !locationError ? (
        <section>
          <SectionTitle>{t.nearby.title}</SectionTitle>
          {task.value.venues.length === 0 && <p>{t.nearby.none(radius)}</p>}
          <MoreList className="rows" items={task.value.venues} name="collect" step={10}>
            {(venue) => (
              <li key={venue.id}>
                <PlaceRow
                  href={paths.collectAt("museum", venue.id)} title={format.name(venue)} detail={t.nearby.count(venue.exhibitionCount)}
                  end={<strong className="distance">{format.distance(venue.distanceKm)}</strong>}
                />
              </li>
            )}
          </MoreList>
        </section>
      ) : (
        <div className="option">
          <Button className="button" onPress={() => locate()}>
            <NavigationArrowIcon size={22} weight="fill" aria-hidden="true" /> {t.nearby.title}
          </Button>
          <p className="note">{t.nearby.note}</p>
        </div>
      )}
      <RecentCities to={paths.collectAt} />
    </>
  );
}

function Shortcuts() {
  const { t, nearby } = useApp();
  return (
    <>
      <a className="row" href={paths.nearby} onClick={() => nearby.locate()}>
        <NavigationArrowIcon size={24} aria-hidden="true" />
        <span className="row-text">
          <span className="row-title">{t.nearby.title}</span>
          <span className="muted">{t.nearby.note}</span>
        </span>
        <CaretRightIcon size={20} aria-hidden="true" />
      </a>
      <RecentCities to={paths.place} />
    </>
  );
}

function RecentCities({ to }: { to: typeof paths.place }) {
  const { t, format } = useApp();
  const cities = useLive(() => recentCities(MAX_RECENT_CITIES), "recent");
  if (!cities || cities.length === 0) return null;
  return (
    <section>
      <SectionTitle>{t.exhibitions.recent}</SectionTitle>
      <ul className="rows">
        {cities.map((city) => (
          <li key={city.key}><PlaceRow icon href={to("city", city.id)} title={format.name(city)} /></li>
        ))}
      </ul>
    </section>
  );
}

function Results({ query, results, collect, onRetry }: { query: string; results: SearchResults; collect: boolean; onRetry: () => void }) {
  const { t, format } = useApp();
  const { cities, museums, similar, error } = results;
  const today = useToday();
  const exhibitions = collect ? results.exhibitions.filter((item) => mayHaveOpened(item, today)) : results.exhibitions;
  const to = collect ? paths.collectAt : paths.place;
  const rows = (items: ExhibitionBase[]) => (collect ? <CollectRows exhibitions={items} ranked /> : <ExhibitionRows items={items} />);
  const ranked = rankMatches(exhibitions, query, today);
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
                  href={to("city", city.id)}
                  title={t.exhibitions.allIn(format.name(city))}
                  detail={city.description}
                />
              </li>
            ))}
            {museums.map((museum) => (
              <li key={museum.id}>
                <PlaceRow
                  href={to("museum", museum.id)}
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
          <SectionTitle count={direct.length}>{t.exhibitions.list}</SectionTitle>
          {rows(direct)}
        </section>
      )}
      {other.length > 0 && (
        <section>
          <SectionTitle>{t.exhibitions.related}</SectionTitle>
          <p className="muted">{t.exhibitions.relatedText(query)}</p>
          {rows(other)}
        </section>
      )}
    </>
  );
}
