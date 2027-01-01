import { useEffect, useState } from "react";
import { FILTER_FROM } from "../config";
import { filterExhibitions, mayHaveOpened } from "../domain/exhibitions";
import type { PlaceKind, Qid } from "../domain/types";
import { isStale, refreshPlace } from "../services/sync";
import { db, placeKey } from "../storage/db";
import { CollectBar, CollectRows } from "./Collect";
import { InfoLinks, Loading, Notice, PageHead, SearchInput, SourceFoot } from "./components";
import { useApp } from "./context";
import { GroupedExhibitions } from "./ExhibitionList";
import { useLive, useTask, useToday } from "./hooks";

/** All recorded exhibitions of a city or a museum, to open or, with `collect`, to tick off. */
export function PlacePage({ kind, id, collect }: {
  kind: PlaceKind;
  id: Qid;
  /** Where to go when done. */
  collect?: string;
}) {
  const { t, lang, format, online } = useApp();
  const today = useToday();
  const [filter, setFilter] = useState("");
  const key = placeKey(kind, id);
  const data = useLive(async () => {
    const place = await db.places.get(key);
    if (!place) return null;
    const exhibitions = (await db.exhibitions.bulkGet(place.exhibitionIds)).flatMap((item) => item ?? []);
    return { place, exhibitions };
  }, key);
  const { task, start } = useTask<void>();
  const refresh = () => void start(() => refreshPlace(kind, id));

  useEffect(() => {
    void db.places.update(key, { openedAt: new Date().toISOString() });
  }, [key]);

  // Also runs after coming back online or after the cache was cleared.
  const needsRefresh = data !== undefined && isStale(data?.place.fetchedAt);
  useEffect(() => {
    if (needsRefresh) refresh();
  }, [needsRefresh, online]);

  const tone = collect ? "brand" : "neutral";
  const problem = task.state === "failed" && (
    <Notice tone="error" onRetry={refresh}>
      {format.error(task.error)}{data && ` ${t.savedDataStays}`}
    </Notice>
  );
  if (!data) {
    return (
      <>
        <PageHead back tone={tone} title={problem ? t.exhibitions.list : undefined} />
        <div className="content">{problem || <Loading />}</div>
      </>
    );
  }

  const { place } = data;
  const exhibitions = collect ? data.exhibitions.filter((item) => mayHaveOpened(item, today)) : data.exhibitions;
  const name = format.name(place);
  const matches = filterExhibitions(exhibitions, filter);
  const description = place.info.descriptions[lang];
  return (
    <>
      <PageHead back tone={tone} title={kind === "city" ? t.exhibitions.inCity(name) : name}>
        {collect ? <p>{t.collect.pick}</p> : <>{description && <p>{description}</p>}<InfoLinks info={place.info} /></>}
      </PageHead>
      <div className="content">
        {problem}
        {exhibitions.length === 0 && <p>{t.exhibitions.noneAt(name)}</p>}
        {exhibitions.length >= FILTER_FROM && (
          <SearchInput label={t.exhibitions.filter(exhibitions.length)} value={filter} onChange={setFilter} />
        )}
        <p className={filter.trim() && matches.length === 0 ? undefined : "visually-hidden"} role="status">
          {filter.trim() && (matches.length > 0 ? t.nearby.count(matches.length) : t.exhibitions.noMatch)}
        </p>
        {collect
          ? <CollectRows key={filter} exhibitions={matches} at={id} name="collect" />
          : <GroupedExhibitions key={filter} exhibitions={matches} at={id} />}
        <SourceFoot id={id} updatedAt={place.fetchedAt} running={task.state === "running"} onReload={refresh} />
      </div>
      {collect && <CollectBar done={collect} />}
    </>
  );
}
