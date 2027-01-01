import { CaretRightIcon, MagnifyingGlassIcon, NavigationArrowIcon, PlusIcon } from "@phosphor-icons/react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { APP_NAME } from "../config";
import { MIN_QUERY_LENGTH, search, type CreatorHit } from "../domain/search";
import { currentVisit } from "../domain/sightings";
import { normalize } from "../domain/text";
import type { Visit } from "../domain/types";
import { syncVisited } from "../services/sync";
import { ArtistRow, EditButton, Loading, MoreList, Notice, SearchInput, SectionTitle, stickerColor } from "./components";
import { useApp } from "./context";
import { Encounters, KnownHere, SeenWorks } from "./Encounters";
import { Hints } from "./Hints";
import { useTask, useToday } from "./hooks";
import { LanguageChoice } from "./LanguageChoice";
import { paths } from "./router";
import { EditVisit } from "./VisitDialog";

/**
 * Made for standing in an exhibition: first say which one, then look up what hangs there.
 * The only text field always searches the visits, never Wikidata. Whoever meant an exhibition takes the text along.
 */
export function HomePage({ onFindExhibition }: { onFindExhibition: (query: string) => void }) {
  const { t, library, format } = useApp();
  const [input, setInput] = useState("");
  const query = useDeferredValue(input);
  const active = normalize(query).length >= MIN_QUERY_LENGTH;
  const result = useMemo(
    () => (library && active ? search(query, library) : null),
    [library, query, active],
  );
  const { task, start } = useTask<void>();

  const current = currentVisit(library?.visits ?? [], useToday());
  const exhibition = current && library?.exhibitions.get(current.exhibitionId);
  // A new exhibition starts with an empty field.
  useEffect(() => setInput(""), [current?.id]);

  const visited = new Set(library?.visits.map((visit) => visit.exhibitionId));
  const pending = [...visited].filter((id) => !library?.exhibitions.get(id)?.detailsFetchedAt).length;
  const found = result ? result.works.length + result.creators.length : 0;

  return (
    <>
      <HomeHead current={current} compact={active} />
      <div className="content">
        <p className="visually-hidden" role="status">
          {result && (found ? t.search.summary(result.works.length, result.creators.length) : t.search.notFound)}
        </p>

        {!library && <Loading />}

        {library && (
          <section className="seen">
            <h2 className={active ? "visually-hidden" : undefined}>{visited.size === 0 ? t.collect.title : t.home.seen}</h2>
            {visited.size === 0 ? (
              <>
                <p>{t.home.seenText}</p>
                <a className="button primary" href={paths.collect}><PlusIcon size={20} weight="bold" aria-hidden="true" /> {t.history.add}</a>
              </>
            ) : (
              <>
                <SearchInput big label={t.search.placeholder} value={input} onChange={setInput} />
                {active ? (
                  // Always in the same place, whatever is found, and above the keyboard.
                  <a className="row" href={paths.exhibitions} onClick={() => onFindExhibition(input.trim())}>
                    <MagnifyingGlassIcon size={24} aria-hidden="true" />
                    <span className="row-text">
                      <span className="row-title">{t.history.add}</span>
                      <span className="muted">{t.exhibitions.titleFor(input.trim())}</span>
                    </span>
                    <CaretRightIcon size={20} aria-hidden="true" />
                  </a>
                ) : <p className="muted">{t.search.ready(visited.size)}</p>}
              </>
            )}
          </section>
        )}

        {pending > 0 && (
          <Notice onRetry={task.state === "running" ? undefined : () => void start(syncVisited)}>
            {t.search.pending(pending)}
            {task.state === "failed" && ` ${format.error(task.error)}`}
          </Notice>
        )}

        {result && found === 0 && <p className="lead">{t.search.notFound}</p>}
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

        {!active && exhibition?.detailsFetchedAt && <KnownHere exhibition={exhibition} sayNone />}
        {!active && !current && <Hints />}
      </div>
    </>
  );
}

/** One element for both states, so that the focus on the heading survives checking in. */
function HomeHead({ current, compact }: {
  current: Visit | null;
  /** While searching, results matter more, especially above a keyboard. */
  compact: boolean;
}) {
  const { t, format, library } = useApp();
  const [editing, setEditing] = useState(false);
  const { title, venue } = current ? format.visit(current, library) : { title: null, venue: null };
  const question = !library ? t.common.loading : compact ? t.home.seen : t.home.where;
  return (
    <header className={`head ${current ? `here ${stickerColor(current.exhibitionId)}` : "brand"} ${compact ? "compact" : ""}`}>
      {!compact && (current ? (
        <div className="checked-in">
          <p className="app-name">{t.home.checkedIn}</p>
          <EditButton label={title ?? ""} onPress={() => setEditing(true)} />
        </div>
      ) : (
        <div className="app-bar">
          <div>
            <p className="app-name">{APP_NAME}</p>
            {library?.visits.length === 0 && <p className="tagline">{t.home.tagline}</p>}
          </div>
          <LanguageChoice className="language" />
        </div>
      ))}
      <h1 tabIndex={-1}>{title ?? question}</h1>
      {!compact && library && (current ? (
        <>
          {venue && <p className="lead">{venue}</p>}
          <div className="choice">
            <a className="button" href={paths.exhibition(current.exhibitionId)}>{t.home.open}</a>
            <a className="button" href={paths.exhibitions}>{t.home.other}</a>
          </div>
        </>
      ) : <FindExhibition />)}
      {editing && current && <EditVisit visit={current} onClose={() => setEditing(false)} />}
    </header>
  );
}

function FindExhibition() {
  const { t, nearby } = useApp();
  return (
    <>
      <div className="choice">
        <a className="button primary" href={paths.nearby} onClick={() => nearby.locate()}>
          <NavigationArrowIcon size={22} weight="fill" aria-hidden="true" /> {t.nearby.title}
        </a>
        <a className="button" href={paths.exhibitions} data-focus="search">
          <MagnifyingGlassIcon size={22} weight="bold" aria-hidden="true" /> {t.home.byName}
        </a>
      </div>
      <p className="note">{t.nearby.note}</p>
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
