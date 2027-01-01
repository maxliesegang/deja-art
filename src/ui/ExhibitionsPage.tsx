import { CaretRightIcon, MagnifyingGlassIcon, NavigationArrowIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Button } from "react-aria-components";
import { MAX_RECENT_CITIES } from "../config";
import { rankMatches } from "../domain/exhibitions";
import { recentCities } from "../storage/db";
import { searchEverything, type SearchResults } from "../wikidata/api";
import { Loading, Notice, PageHead, PlaceRow, SearchInput, SectionTitle } from "./components";
import { useApp } from "./context";
import { ExhibitionRows } from "./ExhibitionList";
import { useLive, useTask } from "./hooks";
import { paths } from "./router";

export function ExhibitionsPage({ asked }: {
  /** A search brought along from the start page; a new object starts it again. */
  asked: { query: string } | null;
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
      <PageHead back tone="brand" title={t.exhibitions.title}>
        <div className="finder" ref={finder}>
          <SearchInput label={t.exhibitions.field} value={input} onChange={change} onSubmit={submit} />
          <Button className="button primary" aria-label={t.exhibitions.search} onPress={submit}>
            <MagnifyingGlassIcon size={24} weight="bold" aria-hidden="true" />
          </Button>
        </div>
      </PageHead>
      <div className="content">
        {task.state === "idle" && <Shortcuts />}
        {task.state === "running" && <Loading>{t.exhibitions.searching}</Loading>}
        {task.state === "failed" && (
          <Notice tone="error" onRetry={() => run(searched)}>{format.error(task.error)}</Notice>
        )}
        {task.state === "done" && (
          <Results key={searched} query={searched} results={task.value} onRetry={() => run(searched)} />
        )}
      </div>
    </>
  );
}

function Shortcuts() {
  const { t, format, nearby } = useApp();
  const cities = useLive(() => recentCities(MAX_RECENT_CITIES), "recent");
  return (
    <>
      <a className="row" href={paths.nearby} onClick={() => nearby.locate()}>
        <NavigationArrowIcon size={24} aria-hidden="true" />
        <span className="row-title">{t.nearby.title}</span>
        <CaretRightIcon size={20} aria-hidden="true" />
      </a>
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
          <SectionTitle count={direct.length}>{t.exhibitions.list}</SectionTitle>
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
