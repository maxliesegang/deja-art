import { useDeferredValue, useMemo, useState } from "react";
import { APP_NAME, APP_TAGLINE } from "../config";
import { MIN_QUERY_LENGTH, search, type CreatorHit } from "../domain/search";
import { normalize } from "../domain/text";
import { syncVisited } from "../services/sync";
import { ArtistRow, EmptyState, Loading, MoreList, Notice, SearchInput, SectionTitle } from "./components";
import { useApp } from "./context";
import { Encounters, SeenWorks } from "./Encounters";
import { Hints } from "./Hints";
import { useTask } from "./hooks";
import { paths } from "./router";

export function SearchPage() {
  const { t, library, format } = useApp();
  const [input, setInput] = useState("");
  const query = useDeferredValue(input);
  const active = normalize(query).length >= MIN_QUERY_LENGTH;
  const result = useMemo(
    () => (library && active ? search(query, library) : null),
    [library, query, active],
  );
  const { task, start } = useTask<void>();

  const visited = new Set(library?.visits.map((visit) => visit.exhibitionId));
  const pending = [...visited].filter((id) => !library?.exhibitions.get(id)?.detailsFetchedAt).length;
  const found = result ? result.works.length + result.creators.length : 0;

  return (
    <>
      <div className={active ? "head brand hero compact" : "head brand hero"}>
        <p className="app-name">{APP_NAME}</p>
        <h1 tabIndex={-1}>{APP_TAGLINE}</h1>
        <SearchInput big label={t.search.placeholder} value={input} onChange={setInput} />
      </div>
      <div className="content">
        <p className="visually-hidden" role="status">
          {result && (found ? t.search.summary(result.works.length, result.creators.length) : t.search.notFound)}
        </p>

        {!library && <Loading />}

        {library && visited.size === 0 && (
          <EmptyState title={t.search.noVisits}>
            <p>{t.search.noVisitsText}</p>
            <a className="button primary" href={paths.exhibitions}>{t.search.findExhibition}</a>
          </EmptyState>
        )}

        {pending > 0 && (
          <Notice onRetry={task.state === "running" ? undefined : () => void start(syncVisited)}>
            {t.search.pending(pending)}
            {task.state === "failed" && ` ${format.error(task.error)}`}
          </Notice>
        )}

        {visited.size > 0 && !active && <p className="muted">{t.search.ready(visited.size)}</p>}
        {visited.size > 0 && result && found === 0 && (
          <div className="empty">
            <p className="lead">{t.search.notFound}</p>
            <a className="button" href={paths.exhibitions}>{t.search.findExhibition}</a>
          </div>
        )}
        {result?.partial && <p className="lead">{t.search.partial}</p>}

        {result && result.works.length > 0 && (
          <section>
            <SectionTitle count={result.works.length}>{t.search.works}</SectionTitle>
            <SeenWorks key={query} hits={result.works} />
          </section>
        )}
        {result && result.creators.length > 0 && (
          <section>
            <SectionTitle count={result.creators.length}>{t.search.creators}</SectionTitle>
            <MoreList key={query} className="people" items={result.creators} step={10}>
              {(hit) => <CreatorCard key={hit.creator.id} hit={hit} />}
            </MoreList>
          </section>
        )}

        {!active && <Hints />}
      </div>
    </>
  );
}

function CreatorCard({ hit }: { hit: CreatorHit }) {
  const { t } = useApp();
  return (
    <li>
      <h3><ArtistRow artist={hit.creator} /></h3>
      {hit.works.length > 0 && <p className="muted">{t.search.creatorWorks(hit.works.length)}</p>}
      <Encounters hit={hit} heading="h4" />
    </li>
  );
}
