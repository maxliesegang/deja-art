import { CaretRightIcon, NavigationArrowIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Label, Radio, RadioGroup } from "react-aria-components";
import { DAY_TRIP_KM, FILTER_FROM, PREVIEW_ROWS } from "../config";
import type { Position } from "../domain/geo";
import { distanceTo, filterSuggestions, groupByCountry, listRunning, suggest, type Suggestion } from "../domain/recommend";
import type { Qid } from "../domain/types";
import { currentPosition, type LocationError } from "../services/device";
import { needsCurrent, refreshCurrent } from "../services/sync";
import { db } from "../storage/db";
import { Loading, Notice, PageHead, SearchInput, SectionTitle, SourceFoot } from "./components";
import { useApp } from "./context";
import { ExhibitionRows } from "./ExhibitionList";
import { useLive, useTask, useToday, type Task } from "./hooks";
import { paths, type DiscoverList } from "./router";

/** So many names are enough to see why an exhibition is recommended. */
const MAX_REASONS = 3;

/**
 * An overview of running exhibitions: those that fit the visits, those nearby, then the rest.
 * Each section only shows its start and leads to the complete list on a page of its own.
 * The data is the same for everyone; matching and distances are worked out on the device.
 */
export function DiscoverPage({ active, list }: { active: boolean; list: DiscoverList | null }) {
  const { t, format, library, online } = useApp();
  const today = useToday();
  const stored = useLive(async () => (await db.current.get("all")) ?? null, "current");
  const { task, start } = useTask<void>();
  const { task: location, start: locate } = useTask<Position>();
  const refresh = () => void start(refreshCurrent);

  // Stays while an exhibition is open, so that "back" finds the list with its filter.
  const latest = useRef(list);
  if (active) latest.current = list;
  const view = latest.current;

  const needsRefresh = active && stored !== undefined && needsCurrent(stored?.fetchedAt);
  useEffect(() => {
    if (needsRefresh) refresh();
  }, [needsRefresh, online]);

  const running = useMemo(
    () => (stored && library ? listRunning(stored.items, library, today) : null),
    [stored, library, today],
  );
  const position = location.state === "done" ? location.value : null;
  const lists = useMemo(() => {
    if (!running || !library) return null;
    const distances = new Map(running.map((item) => [item.base.id, position && distanceTo(item, position)]));
    const distance = (id: Qid) => distances.get(id) ?? Infinity;
    const open = suggest(running, library);
    const near = open
      .filter(({ base }) => distance(base.id) <= DAY_TRIP_KM)
      .sort((a, b) => distance(a.base.id) - distance(b.base.id));
    return {
      all: running,
      matches: open.filter(({ reason }) => reason),
      nearby: near,
      others: open.filter((item) => !item.reason && !near.includes(item)),
      distance,
    };
  }, [running, library, position]);

  const title = view && { matches: t.discover.matches, nearby: t.discover.near, all: t.discover.all }[view];
  const onLocate = () => void locate(currentPosition);
  return (
    <>
      {view
        ? <PageHead key={view} back tone="brand" title={title!} />
        : <PageHead key="overview" tone="brand" title={t.discover.title}><p className="lead">{t.discover.lead}</p></PageHead>}
      <div className="content">
        {task.state === "failed" && (
          <Notice tone="error" onRetry={refresh}>
            {format.error(task.error)}{stored && ` ${t.savedDataStays}`}
          </Notice>
        )}
        {!lists && task.state !== "failed" && <Loading>{t.discover.searching}</Loading>}
        {lists && stored && (
          <>
            {view ? <CompleteList key={view} list={view} lists={lists} location={location} onLocate={onLocate} />
              : lists.all.length > 0 && <Overview lists={lists} location={location} onLocate={onLocate} />}
            <SourceFoot updatedAt={stored.fetchedAt} running={task.state === "running"} onReload={refresh}>
              <p>{stored.items.length > 0 ? t.discover.coverage(stored.items.length) : t.discover.none}</p>
            </SourceFoot>
          </>
        )}
      </div>
    </>
  );
}

interface Lists extends Record<DiscoverList | "others", Suggestion[]> {
  /** In km; infinite if unknown. */
  distance: (id: Qid) => number;
}

interface ViewProps {
  lists: Lists;
  location: Task<Position>;
  onLocate: () => void;
}

function Overview({ lists, location, onLocate }: ViewProps) {
  const { t, library } = useApp();
  const { all, matches, nearby, others, distance } = lists;
  const allWorthwhile = others.length > preview(others).length || all.length >= FILTER_FROM;

  // The button is gone once the location is known, so the focus moves to the result.
  const result = useRef<HTMLElement>(null);
  const located = location.state === "done";
  const wasLocated = useRef(located);
  useEffect(() => {
    if (located && !wasLocated.current) result.current?.focus({ preventScroll: true });
    wasLocated.current = located;
  }, [located]);

  const matching = (
    <section key="matches">
      <SectionTitle count={matches.length}>{t.discover.matches}</SectionTitle>
      {matches.length > 0 ? <Preview list="matches" items={matches} distance={distance} /> : <NoMatches />}
    </section>
  );
  // Without visits there is nothing to match yet, so the exhibitions come before the explanation.
  const hasVisits = Boolean(library?.visits.length);
  return (
    <>
      {hasVisits && matching}
      <section className="result" ref={result} tabIndex={-1}>
        <SectionTitle count={nearby.length}>{t.discover.near}</SectionTitle>
        <Locate location={location} onLocate={onLocate}>
          {nearby.length > 0 ? <Preview list="nearby" items={nearby} distance={distance} /> : <NoneNear />}
        </Locate>
      </section>
      {(others.length > 0 || allWorthwhile) && (
        <section>
          <SectionTitle>{t.discover.others}</SectionTitle>
          {others.length > 0 && <Rows items={preview(others)} distance={distance} />}
          {allWorthwhile && <ShowAll list="all" count={all.length} title={t.discover.all} />}
        </section>
      )}
      {!hasVisits && matching}
    </>
  );
}

/** One or two more take no more space than the link would. */
const preview = (items: Suggestion[]) => (items.length - PREVIEW_ROWS <= 2 ? items : items.slice(0, PREVIEW_ROWS));

function Preview({ list, items, distance }: { list: "matches" | "nearby"; items: Suggestion[]; distance: Lists["distance"] }) {
  const { t } = useApp();
  const shown = preview(items);
  return (
    <>
      <Rows items={shown} distance={distance} />
      {shown.length < items.length && (
        <ShowAll list={list} count={items.length} title={list === "matches" ? t.discover.matches : t.discover.near} />
      )}
    </>
  );
}

function ShowAll({ list, count, title }: { list: DiscoverList; count: number; title: string }) {
  const { t } = useApp();
  const label = t.discover.showAll(count);
  return (
    <a className="row show-all" href={paths.discoverList(list)} aria-label={`${label}: ${title}`}>
      <span className="row-title">{label}</span>
      <CaretRightIcon size={20} aria-hidden="true" />
    </a>
  );
}

/** Everything at once: the data is already here, and a filter is quicker than opening a list bit by bit. */
function CompleteList({ list, lists, location, onLocate }: ViewProps & { list: DiscoverList }) {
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
      {found.length > 0 && (order === "end" ? <Rows items={found} distance={lists.distance} /> : (
        groupByCountry(found, (a, b) => collator.compare(format.name(a), format.name(b))).map(({ country, items: there }) => (
          <section key={country?.id ?? "none"}>
            <SectionTitle count={there.length}>{country ? format.name(country) : t.common.unknownVenue}</SectionTitle>
            <Rows items={there} distance={lists.distance} grouped />
          </section>
        ))
      ))}
    </>
  );
  if (list === "nearby") {
    return <Locate location={location} onLocate={onLocate}>{items.length > 0 ? content : <NoneNear />}</Locate>;
  }
  return list === "matches" && items.length === 0 ? <NoMatches /> : content;
}

function Rows({ items, distance, grouped }: {
  items: Suggestion[];
  distance: Lists["distance"];
  /** Below the country's name, which is then not repeated. */
  grouped?: boolean;
}) {
  const { t, format } = useApp();
  const byId = new Map(items.map((item) => [item.base.id, item]));
  const reasonText = ({ reason }: Suggestion) => {
    if (!reason) return null;
    if (reason.kind === "museum") return t.discover.museum;
    const more = reason.items.length - MAX_REASONS;
    return (
      <>
        {reason.kind === "known" ? t.exhibition.known : t.discover.subject}:{" "}
        <strong>{format.names(reason.items.slice(0, MAX_REASONS))}{more > 0 && ` +${more}`}</strong>
      </>
    );
  };
  return (
    <ExhibitionRows
      items={items.map(({ base }) => base)}
      step={Infinity}
      country={({ id, venues }) => grouped ? null
        : format.names((byId.get(id)?.countries ?? []).filter((country) => !venues.some((venue) => venue.id === country.id)))}
      reason={({ id }) => reasonText(byId.get(id)!)}
      end={({ id }) => Number.isFinite(distance(id)) && <strong className="distance">{format.distance(distance(id))}</strong>}
    />
  );
}

/** Asks for the location first, then shows what depends on it. */
function Locate({ location, onLocate, children }: Omit<ViewProps, "lists"> & { children: ReactNode }) {
  const { t } = useApp();
  if (location.state === "done") return children;
  if (location.state === "running") return <Loading>{t.discover.locating}</Loading>;
  return (
    <>
      {location.state === "failed" && <Notice tone="error">{t.nearby[location.error as LocationError]}</Notice>}
      <div className="actions">
        <Button className="button" onPress={onLocate}>
          <NavigationArrowIcon size={20} weight="fill" aria-hidden="true" /> {t.nearby.use}
        </Button>
        {location.state === "failed" && (
          <a className="button" href={paths.exhibitions} data-focus="search">{t.search.findExhibition}</a>
        )}
      </div>
      <p className="note">{t.discover.nearNote}</p>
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
      <a className="button" href={paths.exhibitions} data-focus="search">{t.history.add}</a>
    </>
  );
}
