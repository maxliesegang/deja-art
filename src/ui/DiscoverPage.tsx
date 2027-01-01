import { ArrowDownIcon, NavigationArrowIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Label, Radio, RadioGroup } from "react-aria-components";
import { DAY_TRIP_KM, FILTER_FROM, PREVIEW_ROWS } from "../config";
import { roundForStorage, type Position } from "../domain/geo";
import {
  bestRecorded, discover, filterSuggestions, groupByCountry, type Discovery, type Reason, type Suggestion,
} from "../domain/recommend";
import type { ExhibitionBase, Qid } from "../domain/types";
import { currentPosition, type LocationError } from "../services/device";
import { needsCurrent, refreshCurrent, syncVisited } from "../services/sync";
import { db } from "../storage/db";
import { Loading, Notice, PageHead, SearchInput, SectionTitle, ShowAll, SourceFoot } from "./components";
import { useApp } from "./context";
import { ExhibitionRows } from "./ExhibitionList";
import { useLive, useTask, useToday, type Task } from "./hooks";
import { paths, type DiscoverList } from "./router";

/** So many names are enough to see why an exhibition is recommended. */
const MAX_REASONS = 3;

/**
 * Answers "what is worth seeing next?": what fits the visits, then what is nearby. The rest is one tap away.
 * Each section only shows its start and leads to the complete list on a page of its own.
 * The data is the same for everyone; matching and distances are worked out on the device.
 */
export function DiscoverPage({ active, list }: { active: boolean; list: DiscoverList | null }) {
  const { t, format, library, online, settings, update } = useApp();
  const today = useToday();
  const stored = useLive(async () => (await db.current.get("all")) ?? null, "current");
  const { task, start } = useTask<void>();
  const { task: location, start: locate, reset: forget } = useTask<Position>();
  const refresh = () => void start(refreshCurrent);

  // Stays while an exhibition is open, so that "back" finds the list with its filter.
  const latest = useRef(list);
  if (active) latest.current = list;
  const view = latest.current;

  const needsRefresh = active && stored !== undefined && needsCurrent(stored?.fetchedAt);
  useEffect(() => {
    if (needsRefresh) refresh();
  }, [needsRefresh, online]);

  // After an update or an import, details of the visits are missing at first. Joins the loading that has already begun.
  const { task: sync, start: startSync } = useTask<void>();
  const missing = new Set(library?.visits.map(({ exhibitionId }) => exhibitionId)
    .filter((id) => !library.exhibitions.get(id)?.extra)).size;
  useEffect(() => {
    if (active && online && missing > 0) void startSync(syncVisited);
  }, [active, online, missing]);
  const underway = ({ state }: Task<void>) => state === "idle" || state === "running";
  // Without a connection, or if loading fails, what is there has to do.
  const preparing = online && ((missing > 0 && underway(sync)) || (stored?.fetchedAt === "" && underway(task)));

  const exact = location.state === "done" ? location.value : null;
  const position = exact ?? settings.location;
  const { rememberLocation } = settings;
  // A new position replaces the one remembered before.
  useEffect(() => {
    if (exact && rememberLocation) update({ location: roundForStorage(exact) });
  }, [exact, rememberLocation]);
  // Deleted under "More": it must not live on here either.
  const remembered = useRef(rememberLocation);
  useEffect(() => {
    if (remembered.current && rememberLocation === null) forget();
    remembered.current = rememberLocation;
  }, [rememberLocation]);

  const { pushedBack } = settings;
  const found = useMemo(
    () => (stored && library ? discover(stored.items, library, today, position, pushedBack) : null),
    [stored, library, today, position, pushedBack],
  );
  // Those that are over by now are forgotten along the way.
  const pushBack = (id: Qid) => update({
    pushedBack: [...pushedBack.filter((other) => other !== id && stored?.items.some(({ base }) => base.id === other)), id],
  });
  const onLocate = () => void locate(currentPosition);
  const hasVisits = Boolean(library?.visits.length);
  const title = view && { matches: t.discover.matches, nearby: t.discover.near, all: t.discover.all }[view];
  const props = found && { found, preparing, location, position, rounded: !exact, onLocate };
  return (
    <>
      {view
        ? <PageHead key={view} back tone="brand" title={title!}>{view === "all" && <p className="lead">{t.discover.allLead}</p>}</PageHead>
        : (
          <PageHead key="overview" tone="brand" title={t.discover.title}>
            <p className="lead">{hasVisits ? t.discover.leadForYou : t.discover.lead}</p>
            {!position && location.state !== "running" && found && found.all.length > 0 && <LocateButton onLocate={onLocate} primary />}
          </PageHead>
        )}
      <div className="content">
        {task.state === "failed" && (
          <Notice tone="error" onRetry={refresh}>
            {format.error(task.error)}{stored && ` ${t.savedDataStays}`}
          </Notice>
        )}
        {!found && task.state !== "failed" && <Loading>{t.discover.searching}</Loading>}
        {props && stored && (
          <>
            {view ? <CompleteList key={view} list={view} {...props} /> : props.found.all.length > 0 && <Overview {...props} onPushBack={pushBack} />}
            <SourceFoot updatedAt={stored.fetchedAt} running={task.state === "running"} onReload={refresh}>
              {(view || props.found.all.length === 0) && (
                <p>{props.found.all.length > 0 ? t.discover.coverage(props.found.all.length) : t.discover.none}</p>
              )}
            </SourceFoot>
          </>
        )}
      </div>
    </>
  );
}

interface ViewProps {
  found: Discovery;
  /** Matches would be incomplete, or wrongly missing. */
  preparing: boolean;
  location: Task<Position>;
  /** Just found, or remembered from last time. */
  position: Position | null;
  /** A remembered position is only good for whole kilometres. */
  rounded: boolean;
  onLocate: () => void;
}

function Overview({ found, preparing, location, position, rounded, onLocate, onPushBack }: ViewProps & { onPushBack: (id: Qid) => void }) {
  const { t, format, library, settings, update } = useApp();
  const { all, matches, nearby, fresh, moreFresh } = found;
  const hasVisits = Boolean(library?.visits.length);

  // One place is kept for something new.
  const best = preview(matches, fresh ? PREVIEW_ROWS - 1 : PREVIEW_ROWS);
  const forYou = fresh ? [...best, fresh] : best;
  // What is recommended above or was pushed back is not repeated here, but is part of the complete list.
  const near = preview(nearby.filter((item) => !forYou.includes(item) && !settings.pushedBack.includes(item.base.id)));
  const rowProps = { found, rounded };

  const [pushed, setPushed] = useState<{ title: string; row: number; before: Qid[] } | null>(null);
  const suggestions = useRef<HTMLElement>(null);
  const focusRow = useRef<number | null>(null);
  // The row is gone, so the focus moves to the one in its place. After undoing, that is the row itself.
  useEffect(() => {
    const row = focusRow.current;
    focusRow.current = null;
    if (row !== null) suggestions.current?.querySelectorAll("li")[row]?.querySelector("button")?.focus({ preventScroll: true });
  }, [settings.pushedBack]);
  const pushButton = (base: ExhibitionBase) => {
    // Only if something else moves up.
    if (base.id === fresh?.base.id ? !moreFresh : best.length === matches.length) return null;
    const title = format.name(base);
    return (
      <Button className="icon-button push-back" aria-label={`${t.discover.pushBack}: ${title}`} onPress={() => {
        const row = forYou.findIndex((item) => item.base.id === base.id);
        focusRow.current = row;
        setPushed({ title, row, before: settings.pushedBack });
        onPushBack(base.id);
      }}>
        <ArrowDownIcon size={20} aria-hidden="true" />
      </Button>
    );
  };
  const undo = ({ row, before }: NonNullable<typeof pushed>) => {
    focusRow.current = row;
    setPushed(null);
    update({ pushedBack: before });
  };

  // The button is gone once the location is known, so the focus moves to what comes next.
  const question = useRef<HTMLDivElement>(null);
  const result = useRef<HTMLElement>(null);
  const located = location.state === "done";
  const wasLocated = useRef(located);
  useEffect(() => {
    if (located && !wasLocated.current) (question.current ?? result.current)?.focus({ preventScroll: true });
    wasLocated.current = located;
  }, [located]);
  // The answer is confirmed in place, until the page is opened anew.
  const [asking, setAsking] = useState(settings.rememberLocation === null);
  useEffect(() => {
    if (settings.rememberLocation === null) setAsking(true);
  }, [settings.rememberLocation]);

  const matching = (
    <section key="matches" ref={suggestions}>
      <SectionTitle>{t.discover.matches}</SectionTitle>
      {preparing ? <Loading>{t.discover.matching}</Loading> : (
        <>
          {matches.length === 0 && <NoMatches />}
          {forYou.length > 0 && <Rows items={forYou} {...rowProps} action={pushButton} />}
          {best.length < matches.length && <ShowAll href={paths.discoverList("matches")} count={matches.length} title={t.discover.matches} />}
          <div role="status" className={pushed ? "action-bar collected" : "visually-hidden"}>
            {pushed && (
              <>
                <p>{t.discover.pushedBack(pushed.title)}</p>
                <Button className="button small" onPress={() => undo(pushed)}>{t.discover.undo}</Button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
  return (
    <>
      <LocationState location={location} />
      {location.state === "done" && asking && <div className="result" ref={question} tabIndex={-1}><AskToRemember position={location.value} /></div>}
      {hasVisits && matching}
      {position && (
        <section className="result" ref={result} tabIndex={-1}>
          <SectionTitle count={nearby.length}>{t.discover.near}</SectionTitle>
          {nearby.length === 0 && <NoneNear />}
          {near.length > 0 && <Rows items={near} {...rowProps} />}
          {near.length < nearby.length && <ShowAll href={paths.discoverList("nearby")} count={nearby.length} title={t.discover.near} />}
          {rounded && <div className="actions"><Button className="button small" onPress={onLocate}>{t.discover.updateLocation}</Button></div>}
        </section>
      )}
      {!preparing && matches.length + nearby.length === 0 && (
        <section>
          <SectionTitle>{t.discover.bestRecorded}</SectionTitle>
          <Rows items={bestRecorded(all, PREVIEW_ROWS)} {...rowProps} />
        </section>
      )}
      {!hasVisits && matching}
      <section>
        <SectionTitle>{t.discover.all}</SectionTitle>
        <p className="muted">{t.discover.coverage(all.length)}</p>
        <ShowAll href={paths.discoverList("all")} count={all.length} title={t.discover.all} />
      </section>
    </>
  );
}

/** One or two more take no more space than the link would. */
const preview = (items: Suggestion[], rows = PREVIEW_ROWS) => (items.length - rows <= 2 ? items : items.slice(0, rows));

/** Comes only after the location was of use, so that the answer is an informed one. */
function AskToRemember({ position }: { position: Position }) {
  const { t, settings, update } = useApp();
  const text = t.discover.remember;
  const answer = useRef<HTMLParagraphElement>(null);
  const { rememberLocation } = settings;
  useEffect(() => {
    if (rememberLocation !== null) answer.current?.focus({ preventScroll: true });
  }, [rememberLocation]);
  if (rememberLocation !== null) {
    return <p className="muted" ref={answer} tabIndex={-1}>{rememberLocation ? text.yesDone : text.noDone}</p>;
  }
  return (
    <div className="ask" role="group" aria-label={text.title}>
      <h3>{text.title}</h3>
      <p>{text.text}</p>
      <div className="actions">
        <Button className="button small" onPress={() => update({ rememberLocation: true, location: roundForStorage(position) })}>{text.yes}</Button>
        <Button className="button small" onPress={() => update({ rememberLocation: false })}>{text.no}</Button>
      </div>
    </div>
  );
}

/** Everything at once: the data is already here, and a filter is quicker than opening a list bit by bit. */
function CompleteList({ list, found: lists, preparing, location, position, rounded, onLocate }: ViewProps & { list: DiscoverList }) {
  const { t, lang, format } = useApp();
  const [filter, setFilter] = useState("");
  const [order, setOrder] = useState<"end" | "country">("end");
  const items = lists[list];
  const found = filterSuggestions(items, filter);
  const collator = new Intl.Collator(lang);

  const content = (
    <>
      {items.length >= FILTER_FROM && (
        <div className="list-tools">
          <SearchInput
            label={t.exhibitions.filter(items.length)} placeholder={t.discover.filterHint} value={filter} onChange={setFilter}
          />
          {list === "all" && (
            <RadioGroup className="segments" value={order} onChange={(value) => setOrder(value as typeof order)}>
              <Label>{t.discover.order}</Label>
              <div>
                <Radio value="end">{t.discover.byEnd}</Radio>
                <Radio value="country">{t.discover.byCountry}</Radio>
              </div>
            </RadioGroup>
          )}
        </div>
      )}
      <p className={found.length > 0 ? "visually-hidden" : undefined} role="status">
        {filter.trim() && (found.length > 0 ? t.nearby.count(found.length) : t.exhibitions.noMatch)}
      </p>
      {found.length > 0 && (order === "end" ? <Rows items={found} found={lists} rounded={rounded} /> : (
        groupByCountry(found, (a, b) => collator.compare(format.name(a), format.name(b))).map(({ country, items: there }) => (
          <section key={country?.id ?? "none"}>
            <SectionTitle count={there.length}>{country ? format.name(country) : t.common.unknownVenue}</SectionTitle>
            <Rows items={there} found={lists} rounded={rounded} grouped />
          </section>
        ))
      ))}
    </>
  );
  if (list === "nearby" && !position) {
    return (
      <>
        <LocationState location={location} />
        {location.state !== "running" && <LocateButton onLocate={onLocate} />}
      </>
    );
  }
  if (list === "matches" && preparing) return <Loading>{t.discover.matching}</Loading>;
  if (items.length > 0) return content;
  return list === "nearby" ? <NoneNear /> : list === "matches" ? <NoMatches /> : null;
}

function Rows({ items, found, rounded, grouped, action }: {
  items: Suggestion[];
  found: Discovery;
  rounded: boolean;
  /** Below the country's name, which is then not repeated. */
  grouped?: boolean;
  action?: (item: ExhibitionBase) => ReactNode;
}) {
  const { t, format, library } = useApp();
  const byId = new Map(items.map((item) => [item.base.id, item]));
  const distance = (id: Qid) => {
    const km = found.distance(id);
    return km === null ? null : <strong className="distance">{format.distance(rounded ? Math.max(1, Math.round(km)) : km)}</strong>;
  };
  return (
    <ExhibitionRows
      items={items.map(({ base }) => base)}
      step={Infinity}
      // Nobody needs to be told where a museum is that they have been to.
      country={({ id, venues }) => grouped || byId.get(id)?.atKnownMuseum ? null
        : format.names((byId.get(id)?.countries ?? []).filter((country) => !venues.some((venue) => venue.id === country.id)))}
      // Left out next to a reason, which says more, and for visited exhibitions, where it is obvious.
      venueNote={({ id }) => {
        const item = byId.get(id);
        const visited = library?.visits.some(({ exhibitionId }) => exhibitionId === id);
        return item?.atKnownMuseum && !item.reason && !visited ? t.discover.museum : null;
      }}
      reason={({ id }) => {
        const reason = byId.get(id)?.reason;
        return id === found.fresh?.base.id ? <strong>{t.discover.fresh}</strong> : reason && <ReasonText reason={reason} />;
      }}
      end={({ id }) => distance(id)}
      action={action}
    />
  );
}

/** Stands for the name until the sentence is built, because its place differs between languages. */
const MARK = "\u0001";

function ReasonText({ reason }: { reason: Reason }) {
  const { t, format, library } = useApp();
  if (!library) return null;
  const more = reason.kind === "company" ? 0 : reason.items.length - MAX_REASONS;
  const names = reason.kind === "company" ? format.name(reason.artist)
    : format.names(reason.items.slice(0, MAX_REASONS)) + (more > 0 ? ` +${more}` : "");
  const sentence = reason.kind === "company" ? t.discover.company(MARK, format.name(reason.with), reason.shows)
    : t.discover[reason.kind](MARK, format.shortTitle(reason.visit, library));
  const [before, after] = sentence.split(MARK);
  return <>{before}<strong>{names}</strong>{after}</>;
}

function LocateButton({ onLocate, primary }: { onLocate: () => void; primary?: boolean }) {
  const { t } = useApp();
  return (
    <>
      <Button className={primary ? "button primary" : "button"} onPress={onLocate}>
        <NavigationArrowIcon size={20} weight="fill" aria-hidden="true" /> {t.nearby.use}
      </Button>
      <p className="note">{t.discover.nearNote}</p>
    </>
  );
}

function LocationState({ location }: { location: Task<Position> }) {
  const { t } = useApp();
  if (location.state === "running") return <Loading>{t.discover.locating}</Loading>;
  if (location.state !== "failed") return null;
  return (
    <>
      <Notice tone="error">{t.nearby[location.error as LocationError]}</Notice>
      <a className="button" href={paths.exhibitions} data-focus="search">{t.search.findExhibition}</a>
    </>
  );
}

function NoneNear() {
  const { t } = useApp();
  return <p role="status">{t.discover.noneNear(DAY_TRIP_KM)}</p>;
}

function NoMatches() {
  const { t, library } = useApp();
  if (library?.visits.length) return <p>{t.discover.noMatches}</p>;
  return (
    <>
      <p>{t.discover.noVisits}</p>
      <a className="button" href={paths.collect}>{t.history.add}</a>
    </>
  );
}
