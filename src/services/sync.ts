import { CACHE_MAX_AGE_MS, CURRENT_MAX_AGE_MS } from "../config";
import type { Artist, Exhibition, ExhibitionBase, PlaceKind, Qid, WorkDetails } from "../domain/types";
import { db, saveArtist, saveBases, saveCurrent, saveDetails, savePlace, saveWork } from "../storage/db";
import { fetchArtist, fetchCurrent, fetchDetails, fetchPlace, fetchWork } from "../wikidata/api";
import { fetchPictures, MAX_FILES } from "../wikidata/commons";

const BATCH_SIZE = 10;

export function isStale(fetchedAt: string | null | undefined, now = Date.now(), maxAge = CACHE_MAX_AGE_MS): boolean {
  return !fetchedAt || now - Date.parse(fetchedAt) > maxAge;
}

/** Also true for entries stored before the app knew about links and descriptions. */
export const needsDetails = (exhibition: Exhibition | null | undefined) =>
  !exhibition?.extra || isStale(exhibition.detailsFetchedAt);

/** Requests for the same thing share one promise. */
const inFlight = new Map<string, Promise<unknown>>();
function once<T>(key: string, task: () => Promise<T>): Promise<T> {
  const running = inFlight.get(key) as Promise<T> | undefined;
  if (running) return running;
  const promise = task().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

export type RefreshResult = { status: "ok"; id: Qid } | { status: "missing" };

/** Cached data is only replaced after everything has arrived. */
export function refreshExhibition(id: Qid): Promise<RefreshResult> {
  return once(`exhibition:${id}`, async () => {
    const details = await fetchDetails([id]);
    await saveDetails(details);
    const target = details.redirects.get(id) ?? id;
    return details.exhibitions.some((ex) => ex.id === target)
      ? { status: "ok", id: target }
      : { status: "missing" };
  });
}

export function refreshPlace(kind: PlaceKind, id: Qid): Promise<void> {
  return once(`${kind}:${id}`, async () => savePlace(kind, id, await fetchPlace(kind, id)));
}

/** Also true if only the pictures failed last time. */
export const needsArtist = (artist: Artist | null | undefined) =>
  !artist || artist.picturesFailed || isStale(artist.fetchedAt);

export function refreshArtist(id: Qid): Promise<RefreshResult> {
  return once(`artist:${id}`, async () => {
    const details = await fetchArtist(id);
    if (!details) return { status: "missing" };
    await saveArtist(details);
    return { status: "ok", id: details.id };
  });
}

/** Also true if only the picture failed last time. */
export const needsWork = (work: WorkDetails | null | undefined) =>
  !work || work.pictureFailed || isStale(work.fetchedAt);

export function refreshWork(id: Qid): Promise<RefreshResult> {
  return once(`work:${id}`, async () => {
    const details = await fetchWork(id);
    if (!details) return { status: "missing" };
    await saveWork(details);
    return { status: "ok", id: details.id };
  });
}

export const needsCurrent = (fetchedAt: string | undefined) => isStale(fetchedAt, Date.now(), CURRENT_MAX_AGE_MS);

export function refreshCurrent(): Promise<void> {
  return once("current", async () => { await saveCurrent(await fetchCurrent()); });
}

/** Loads missing or outdated thumbnails. What has arrived is kept if a later part fails. */
export function refreshThumbnails(files: string[]): Promise<void> {
  return once(`thumbnails:${files.join("|")}`, async () => {
    const cached = await db.thumbnails.bulkGet(files);
    const stale = files.filter((_, i) => isStale(cached[i]?.fetchedAt));
    for (let i = 0; i < stale.length; i += MAX_FILES) {
      const part = stale.slice(i, i + MAX_FILES);
      const pictures = await fetchPictures(part, 500);
      const fetchedAt = new Date().toISOString();
      await db.thumbnails.bulkPut(part.map((file) => ({ file, picture: pictures.get(file) ?? null, fetchedAt })));
    }
  });
}

/** Loads missing or outdated details of all visited exhibitions, e.g. after an import. */
export function syncVisited(): Promise<void> {
  return once("visited", async () => {
    const ids = [...new Set((await db.visits.toArray()).map((visit) => visit.exhibitionId))];
    const cached = await db.exhibitions.bulkGet(ids);
    const stale = ids.filter((_, i) => needsDetails(cached[i]));
    for (let i = 0; i < stale.length; i += BATCH_SIZE) {
      await saveDetails(await fetchDetails(stale.slice(i, i + BATCH_SIZE)));
    }
  });
}

const SOON_MS = 1000;
let soon: ReturnType<typeof setTimeout> | undefined;

/** For several visits in a row: waits for a pause, so that they share their requests. */
export function syncVisitedSoon(): void {
  clearTimeout(soon);
  // A run that had already started does not know the latest visits, hence the second one.
  soon = setTimeout(() => { syncVisited().then(syncVisited).catch(() => undefined); }, SOON_MS);
}

/** Makes a search result available on its own page right away. */
export const rememberExhibition = (base: ExhibitionBase) => saveBases([base]);
