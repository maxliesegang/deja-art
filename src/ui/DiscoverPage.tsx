import { NavigationArrowIcon } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef } from "react";
import { Button } from "react-aria-components";
import { DAY_TRIP_KM } from "../config";
import type { Position } from "../domain/geo";
import { distanceTo, suggest, type Suggestion } from "../domain/recommend";
import type { Qid } from "../domain/types";
import { currentPosition, type LocationError } from "../services/device";
import { needsCurrent, refreshCurrent } from "../services/sync";
import { db } from "../storage/db";
import { Loading, Notice, PageHead, SectionTitle, SourceFoot } from "./components";
import { useApp } from "./context";
import { ExhibitionRows } from "./ExhibitionList";
import { useLive, useTask, useToday, type Task } from "./hooks";
import { paths } from "./router";

/** So many names are enough to see why an exhibition is recommended. */
const MAX_REASONS = 3;

/**
 * Running exhibitions that fit the visits, then those nearby, then the rest.
 * The list is the same for everyone; matching and distances are worked out on the device.
 */
export function DiscoverPage({ active }: { active: boolean }) {
  const { t, format, library, online } = useApp();
  const today = useToday();
  const stored = useLive(async () => (await db.current.get("all")) ?? null, "current");
  const { task, start } = useTask<void>();
  const { task: location, start: locate } = useTask<Position>();
  const refresh = () => void start(refreshCurrent);

  const needsRefresh = active && stored !== undefined && needsCurrent(stored?.fetchedAt);
  useEffect(() => {
    if (needsRefresh) refresh();
  }, [needsRefresh, online]);

  const suggestions = useMemo(
    () => (stored && library ? suggest(stored.items, library, today) : null),
    [stored, library, today],
  );
  return (
    <>
      <PageHead tone="brand" title={t.discover.title}><p className="lead">{t.discover.lead}</p></PageHead>
      <div className="content">
        {task.state === "failed" && (
          <Notice tone="error" onRetry={refresh}>
            {format.error(task.error)}{stored && ` ${t.savedDataStays}`}
          </Notice>
        )}
        {!suggestions && task.state !== "failed" && <Loading>{t.discover.searching}</Loading>}
        {suggestions && stored && (
          <>
            {suggestions.length > 0 && (
              <Suggestions items={suggestions} location={location} onLocate={() => void locate(currentPosition)} />
            )}
            <SourceFoot updatedAt={stored.fetchedAt} running={task.state === "running"} onReload={refresh}>
              <p>{stored.items.length > 0 ? t.discover.coverage(stored.items.length) : t.discover.none}</p>
            </SourceFoot>
          </>
        )}
      </div>
    </>
  );
}

function Suggestions({ items, location, onLocate }: {
  items: Suggestion[];
  location: Task<Position>;
  onLocate: () => void;
}) {
  const { t, format, library } = useApp();
  const position = location.state === "done" ? location.value : null;
  const distances = new Map(items.map((item) => [item.base.id, position && distanceTo(item, position)]));
  const distance = (id: Qid) => distances.get(id) ?? Infinity;
  const byDistance = position ? [...items].sort((a, b) => distance(a.base.id) - distance(b.base.id) || 0) : items;

  const matches = items.filter(({ reason }) => reason);
  const near = byDistance.filter(({ base }) => distance(base.id) <= DAY_TRIP_KM);
  const others = byDistance.filter((item) => !item.reason && !near.includes(item));

  const rows = (list: Suggestion[], step: number) => {
    const byId = new Map(list.map((item) => [item.base.id, item]));
    return (
      <ExhibitionRows
        items={list.map(({ base }) => base)}
        step={step}
        country={({ id, venues }) =>
          format.names((byId.get(id)?.countries ?? []).filter((country) => !venues.some((venue) => venue.id === country.id)))}
        reason={({ id }) => reasonText(byId.get(id)!)}
        end={({ id }) => Number.isFinite(distance(id)) && <strong className="distance">{format.distance(distance(id))}</strong>}
      />
    );
  };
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

  // The button is gone once the location is known, so the focus moves to the result.
  const nearby = useRef<HTMLElement>(null);
  const located = position !== null;
  useEffect(() => {
    if (located) nearby.current?.focus({ preventScroll: true });
  }, [located]);

  return (
    <>
      <section>
        <SectionTitle count={matches.length}>{t.discover.matches}</SectionTitle>
        {matches.length > 0 ? rows(matches, 5) : library?.visits.length ? <p>{t.discover.noMatches}</p> : (
          <>
            <p>{t.discover.noVisits}</p>
            <a className="button" href={paths.exhibitions} data-focus="search">{t.history.add}</a>
          </>
        )}
      </section>
      <section className="result" ref={nearby} tabIndex={-1}>
        <SectionTitle count={near.length}>{t.discover.near}</SectionTitle>
        {location.state === "failed" && <Notice tone="error">{t.nearby[location.error as LocationError]}</Notice>}
        {location.state === "running" && <Loading>{t.discover.locating}</Loading>}
        {(location.state === "idle" || location.state === "failed") && (
          <>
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
        )}
        {position && (near.length > 0 ? rows(near, 5) : <p role="status">{t.discover.noneNear(DAY_TRIP_KM)}</p>)}
      </section>
      {others.length > 0 && (
        <section>
          <SectionTitle count={others.length}>{t.discover.others}</SectionTitle>
          {rows(others, 5)}
        </section>
      )}
    </>
  );
}
