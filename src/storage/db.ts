import Dexie, { type Table, type Transaction } from "dexie";
import type { Artist, Creator, CurrentExhibition, Exhibition, ExhibitionBase, Info, Labels, Picture, PlaceKind, Qid, Visit, Work, WorkDetails } from "../domain/types";
import type { Library } from "../domain/sightings";
import type { ArtistDetails, Details, FetchedWork, PlaceDetails } from "../wikidata/api";

/** A city or museum whose exhibitions have been listed. */
export interface Place {
  key: string;
  kind: PlaceKind;
  id: Qid;
  labels: Labels;
  info: Info;
  exhibitionIds: Qid[];
  fetchedAt: string;
  openedAt: string;
}

/** Small picture for lists. Null if Commons has no free picture of that name. */
export interface Thumbnail {
  file: string;
  picture: Picture | null;
  fetchedAt: string;
}

/** All running exhibitions. Always replaced as a whole, so there is only one entry. */
export interface CurrentList {
  key: "all";
  items: CurrentExhibition[];
  fetchedAt: string;
}

export const placeKey = (kind: PlaceKind, id: Qid) => `${kind}:${id}`;

/** Makes cached names load again once online. Until then, everything stays usable offline. */
async function reloadNames(change: Transaction): Promise<void> {
  await change.table<Exhibition>("exhibitions").toCollection().modify((exhibition) => { exhibition.extra = null; });
  for (const name of ["places", "artists", "workDetails", "current"]) {
    await change.table<{ fetchedAt: string }>(name).toCollection().modify((entry) => { entry.fetchedAt = ""; });
  }
}

class Database extends Dexie {
  /** Personal data. */
  visits!: Table<Visit, string>;
  /** Everything below is cache and can be fetched again. */
  exhibitions!: Table<Exhibition, Qid>;
  works!: Table<Work, Qid>;
  creators!: Table<Creator, Qid>;
  places!: Table<Place, string>;
  artists!: Table<Artist, Qid>;
  thumbnails!: Table<Thumbnail, string>;
  workDetails!: Table<WorkDetails, Qid>;
  current!: Table<CurrentList, string>;

  constructor() {
    super("exhibition-visits");
    this.version(1).stores({
      visits: "id, exhibitionId",
      exhibitions: "id",
      works: "id",
      creators: "id",
      cityLists: "cityId",
    });
    this.version(2)
      .stores({ cityLists: null, places: "key" })
      .upgrade((change) =>
        change.table<Exhibition>("exhibitions").toCollection().modify((exhibition) => { exhibition.extra = null; }));
    this.version(3).stores({ artists: "id" });
    // Without `extra`, details are loaded again, which adds the works' picture names.
    this.version(4)
      .stores({ thumbnails: "file" })
      .upgrade(async (change) => {
        await change.table<Work>("works").toCollection().modify((work) => { work.imageFile = null; });
        await change.table<Exhibition>("exhibitions").toCollection().modify((exhibition) => { exhibition.extra = null; });
      });
    this.version(5).stores({ workDetails: "id" });
    this.version(6).stores({ current: "key" });
    // Polish, Ukrainian, Russian, Turkish and Arabic.
    this.version(7).upgrade(reloadNames);
    // Lithuanian.
    this.version(8).upgrade(reloadNames);
    // Movements and shared exhibitions, for recommendations. Empty until loaded.
    this.version(9).upgrade(async (change) => {
      await change.table<Creator>("creators").toCollection().modify((creator) => { creator.movementIds = []; });
      await change.table<Exhibition>("exhibitions").toCollection().modify((exhibition) => { exhibition.extra = null; });
      await change.table<CurrentList>("current").toCollection().modify((list) => {
        list.fetchedAt = "";
        list.items = list.items.map((item) => ({ ...item, artists: [], movements: [], company: [] }));
      });
    });
    // Works without a picture on the artist's page. Until loaded, the others stay.
    this.version(10).upgrade((change) =>
      change.table<Artist>("artists").toCollection().modify((artist) => { artist.fetchedAt = ""; }));
  }
}

export const db = new Database();
const cacheTables = [db.exhibitions, db.works, db.creators, db.places, db.artists, db.thumbnails, db.workDetails, db.current];

/** Updates list data without losing works and creators that were already loaded. */
export async function saveBases(bases: ExhibitionBase[]): Promise<void> {
  await db.transaction("rw", db.exhibitions, async () => {
    const existing = await db.exhibitions.bulkGet(bases.map(({ id }) => id));
    await db.exhibitions.bulkPut(
      bases.map((base, i) => ({
        ...base,
        extra: existing[i]?.extra ?? null,
        workIds: existing[i]?.workIds ?? [],
        creatorIds: existing[i]?.creatorIds ?? [],
        detailsFetchedAt: existing[i]?.detailsFetchedAt ?? null,
      })),
    );
  });
}

export async function savePlace(kind: PlaceKind, id: Qid, { exhibitions, ...details }: PlaceDetails) {
  const now = new Date().toISOString();
  await db.transaction("rw", db.exhibitions, db.places, async () => {
    await saveBases(exhibitions);
    const key = placeKey(kind, id);
    const openedAt = (await db.places.get(key))?.openedAt ?? now;
    await db.places.put({
      ...details, key, kind, id, openedAt, exhibitionIds: exhibitions.map((ex) => ex.id), fetchedAt: now,
    });
  });
}

export async function saveArtist({ exhibitions, ...details }: ArtistDetails): Promise<void> {
  await db.transaction("rw", db.exhibitions, db.artists, async () => {
    await saveBases(exhibitions);
    await db.artists.put({
      ...details, exhibitionIds: exhibitions.map((ex) => ex.id), fetchedAt: new Date().toISOString(),
    });
  });
}

export async function saveWork({ exhibitions, ...details }: FetchedWork): Promise<void> {
  await db.transaction("rw", db.exhibitions, db.workDetails, async () => {
    await saveBases(exhibitions);
    await db.workDetails.put({
      ...details, exhibitionIds: exhibitions.map((ex) => ex.id), fetchedAt: new Date().toISOString(),
    });
  });
}

export const saveCurrent = (items: CurrentExhibition[]) =>
  db.current.put({ key: "all", items, fetchedAt: new Date().toISOString() });

/** Cities worth going back to, latest first. */
export async function recentCities(limit: number): Promise<Place[]> {
  return (await db.places.toArray())
    .filter(({ kind, exhibitionIds }) => kind === "city" && exhibitionIds.length > 0)
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
    .slice(0, limit);
}

/** Stores details and moves visits of merged entries to the surviving entry. */
export async function saveDetails(details: Details): Promise<void> {
  await db.transaction("rw", [db.visits, db.exhibitions, db.works, db.creators], async () => {
    await db.exhibitions.bulkPut(details.exhibitions);
    await db.works.bulkPut(details.works);
    await db.creators.bulkPut(details.creators);
    for (const [from, to] of details.redirects) {
      if (!details.exhibitions.some(({ id }) => id === to)) continue;
      await db.visits.where("exhibitionId").equals(from).modify({ exhibitionId: to });
      await db.exhibitions.delete(from);
    }
  });
}

export async function loadLibrary(): Promise<Library> {
  return db.transaction("r", [db.visits, db.exhibitions, db.works, db.creators], async () => {
    const visits = await db.visits.toArray();
    const byId = <T extends { id: Qid }>(items: (T | undefined)[]) =>
      new Map(items.flatMap((item) => (item ? [[item.id, item] as const] : [])));
    const exhibitions = byId(
      await db.exhibitions.bulkGet([...new Set(visits.map((visit) => visit.exhibitionId))]),
    );
    const all = [...exhibitions.values()];
    const works = byId(await db.works.bulkGet([...new Set(all.flatMap((ex) => ex.workIds))]));
    const creators = byId(await db.creators.bulkGet([...new Set(all.flatMap((ex) => ex.creatorIds))]));
    return { visits, exhibitions, works, creators };
  });
}

/** Existing visits always win, so importing the same file twice changes nothing. */
export async function importVisits(visits: Visit[]): Promise<{ added: number; skipped: number }> {
  return db.transaction("rw", db.visits, async () => {
    const known = new Set(await db.visits.toCollection().primaryKeys());
    const fresh = new Map(visits.filter(({ id }) => !known.has(id)).map((visit) => [visit.id, visit]));
    await db.visits.bulkAdd([...fresh.values()]);
    return { added: fresh.size, skipped: visits.length - fresh.size };
  });
}

/** Never touches visits. */
export async function clearCache(): Promise<void> {
  await db.transaction("rw", cacheTables, async () => {
    await Promise.all(cacheTables.map((table) => table.clear()));
  });
}

export async function clearEverything(): Promise<void> {
  await db.transaction("rw", [db.visits, ...cacheTables], async () => {
    await Promise.all([db.visits, ...cacheTables].map((table) => table.clear()));
  });
}
