import { isCurrent, isTemporary, phaseOf } from "../domain/exhibitions";
import { todayIso } from "../domain/fuzzyDate";
import { COARSENING_ERROR_KM, coarsen, distanceKm, type Position } from "../domain/geo";
import { isIdentifiable } from "../domain/sightings";
import { similarity, splitQuery, type QueryParts } from "../domain/query";
import { tokenize } from "../domain/text";
import type {
  Artist, Creator, CurrentExhibition, Exhibition, ExhibitionBase, Info, Labels, Lang, Named, PlaceKind, Qid, Work, WorkDetails,
} from "../domain/types";
import { sparql } from "./client";
import { fetchPictures } from "./commons";
import {
  earliestOf, parseArtistWorks, emptyInfo, parseCreators, parseExhibitions, parseInfo, parseLabels, parsePoint, parseResolved,
  parseWorkDetails, parseWorks, qidOf, type Names, type RawExhibition, type RawInfo,
} from "./parse";
import * as q from "./queries";
import { entitySearch, fullText } from "./search";

const LABEL_CHUNK = 250;
const MAX_PICTURED_WORKS = 24;
const MAX_UNPICTURED_WORKS = 60;
/** Some paintings list every object in them. */
const MAX_DEPICTED = 8;

function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

const unite = (lists: Qid[][]): Qid[] => [...new Set(lists.flat())];

type NameLookup = (id: Qid) => Names;

async function fetchNames(ids: Iterable<Qid>): Promise<NameLookup> {
  const unique = [...new Set(ids)];
  const load = async (query: (ids: Qid[]) => string, list: Qid[]) =>
    parseLabels((await Promise.all(chunk(list, LABEL_CHUNK).map((part) => sparql(query(part))))).flat());
  const names = await load(q.labelsQuery, unique);
  const unnamed = unique.filter((id) => Object.keys(names.get(id)?.labels ?? {}).length === 0);
  for (const [id, found] of await load(q.anyLabelQuery, unnamed)) {
    names.set(id, { labels: found.labels, all: [...new Set([...(names.get(id)?.all ?? []), ...found.all])] });
  }
  return (id) => names.get(id) ?? { labels: {}, all: [] };
}

const named = (id: Qid, names: NameLookup): Named => ({ id, labels: names(id).labels });

async function fetchBases(selection: string, keep: (raw: RawExhibition) => boolean = () => true): Promise<ExhibitionBase[]> {
  const raw = parseExhibitions(await sparql(q.exhibitionsQuery(selection))).filter(keep);
  const names = await fetchNames(raw.flatMap((ex) => [ex.id, ...ex.venueIds]));
  return raw.map(({ venueIds, ...ex }) => ({
    ...ex,
    labels: names(ex.id).labels,
    venues: venueIds.map((id) => named(id, names)),
  }));
}

async function fetchTraits(ids: Iterable<Qid>) {
  const rows = (await Promise.all(chunk([...new Set(ids)], LABEL_CHUNK).map((part) => sparql(q.traitsQuery(part))))).flat();
  const people = new Set<Qid>();
  const movements = new Map<Qid, Qid[]>();
  for (const row of rows) {
    const id = qidOf(row, "item");
    const movement = qidOf(row, "value");
    if (id && row.kind?.value === "person") people.add(id);
    if (id && movement && row.kind?.value === "movement") movements.set(id, unite([movements.get(id) ?? [], [movement]]));
  }
  return { people, movementsOf: (id: Qid) => movements.get(id) ?? [] };
}

async function fetchInfo(ids: Iterable<Qid>): Promise<Map<Qid, RawInfo>> {
  const parts = chunk([...new Set(ids)], LABEL_CHUNK).map((part) => sparql(q.infoQuery(part)));
  return parseInfo((await Promise.all(parts)).flat());
}

/** Without the raw IDs, which are stored as names instead. */
const plainInfo = (raw: RawInfo | undefined): Info => {
  if (!raw) return emptyInfo();
  const { descriptions, website, describedAt, wikipedia } = raw;
  return { descriptions, website, describedAt, wikipedia };
};

export interface PlaceDetails {
  labels: Labels;
  info: Info;
  exhibitions: ExhibitionBase[];
}

export async function fetchPlace(kind: PlaceKind, id: Qid): Promise<PlaceDetails> {
  const [exhibitions, names, info] = await Promise.all([
    fetchBases(kind === "city" ? q.inCity(id) : q.atVenue(id)),
    fetchNames([id]),
    kind === "museum" ? fetchInfo([id]) : new Map<Qid, RawInfo>(),
  ]);
  return { labels: names(id).labels, info: plainInfo(info.get(id)), exhibitions };
}

export interface CityMatch extends Named {
  description: string | null;
}

export interface MuseumMatch extends Named {
  exhibitionCount: number;
}

async function searchCities(texts: string[], lang: Lang, fuzzy: boolean): Promise<CityMatch[]> {
  const ids = unite(await Promise.all(texts.map((text) => entitySearch(text, lang))));
  if (ids.length === 0) return [];
  const rows = await sparql(q.citiesQuery(ids, lang));
  const found = rows.flatMap((row) => {
    const id = qidOf(row, "city");
    return id ? [{ id, description: row.cityDescription?.value ?? null }] : [];
  });
  const names = await fetchNames(found.map(({ id }) => id));
  // Wikidata also matches beginnings: "Richter" is not a search for Richterswil.
  return found
    .filter(({ id }) => texts.some((text) => {
      const wanted = tokenize(text);
      const { matched, errors } = similarity(wanted, names(id).all);
      return matched === wanted.length && (fuzzy || errors === 0);
    }))
    .slice(0, 3)
    .map((city) => ({ ...city, labels: names(city.id).labels }));
}

async function fetchMuseums(searches: Promise<Qid[]>[], limit: number): Promise<(MuseumMatch & { names: string[] })[]> {
  const ids = unite(await Promise.all(searches));
  if (ids.length === 0) return [];
  const found = (await sparql(q.venuesQuery(ids, limit))).flatMap((row) => {
    const id = qidOf(row, "venue");
    return id ? [{ id, exhibitionCount: Number(row.count?.value ?? 0) }] : [];
  });
  const names = await fetchNames(found.map(({ id }) => id));
  return found.map((museum) => ({ ...museum, labels: names(museum.id).labels, names: names(museum.id).all }));
}

const withoutNames = ({ id, labels, exhibitionCount }: MuseumMatch): MuseumMatch => ({ id, labels, exhibitionCount });

async function searchMuseums(text: string, words: string[], lang: Lang): Promise<MuseumMatch[]> {
  const searches = [entitySearch(text, lang), fullText(q.searchTerms(words, false), q.VENUE_CLASSES, 20)];
  return (await fetchMuseums(searches, 8)).map(withoutNames);
}

/** Any one of the words is enough and may be misspelt, so the best have to be picked here. */
async function searchSimilarMuseums({ subject, distinctive }: QueryParts): Promise<MuseumMatch[]> {
  const searches = subject.map((word) => fullText(q.searchTerms([word], true), q.VENUE_CLASSES, 50));
  const rated = (await fetchMuseums(searches, 100))
    .map((museum) => ({ museum, ...similarity(distinctive, museum.names) }));
  const best = Math.max(1, ...rated.map(({ matched }) => matched));
  return rated
    .filter(({ matched }) => matched === best)
    .sort((a, b) => a.errors - b.errors || b.museum.exhibitionCount - a.museum.exhibitionCount)
    .slice(0, 8)
    .map(({ museum }) => withoutNames(museum));
}

/** Matches the entry's own text, or a person who took part, is its subject or has a work in it. */
async function searchExhibitions(words: string[], fuzzy = false): Promise<ExhibitionBase[]> {
  const text = q.searchTerms(words, fuzzy);
  const [exhibitions, people] = await Promise.all([
    fullText(text, q.SEARCHED_CLASSES, 100), fullText(text, [q.HUMAN], 10),
  ]);
  return exhibitions.length + people.length > 0 ? fetchBases(q.matching(exhibitions, people)) : [];
}

export interface SearchResults {
  cities: CityMatch[];
  museums: MuseumMatch[];
  exhibitions: ExhibitionBase[];
  /** Nothing matched exactly, so these only resemble the search. */
  similar: boolean;
  /** Set if a part failed; the other parts are still useful. */
  error: unknown;
}

/** Only fails if nothing at all came back. */
async function collect(
  similar: boolean, parts: [Promise<CityMatch[]>, Promise<MuseumMatch[]>, Promise<ExhibitionBase[]>],
): Promise<SearchResults> {
  const [cities, museums, exhibitions] = await Promise.allSettled(parts);
  const failed = [cities, museums, exhibitions].filter((part) => part.status === "rejected");
  if (failed.length === 3) throw failed[0]!.reason;
  const value = <T>(part: PromiseSettledResult<T[]>) => (part.status === "fulfilled" ? part.value : []);
  return {
    cities: value(cities), museums: value(museums), exhibitions: value(exhibitions), similar,
    error: failed[0]?.reason ?? null,
  };
}

/** First takes the words as typed. If that leads nowhere, allows typing errors and words that do not fit. */
export async function searchEverything(input: string, lang: Lang): Promise<SearchResults> {
  const text = q.sanitizeSearch(input);
  if (!text) return { cities: [], museums: [], exhibitions: [], similar: false, error: null };
  const parts = splitQuery(text);
  const { words, distinctive, place } = parts;

  const exact = await collect(false, [
    searchCities(place ? [text, place] : [text], lang, false),
    searchMuseums(text, words, lang),
    searchExhibitions(words),
  ]);
  const found = exact.museums.length + exact.exhibitions.length > 0;
  // In "louisiana museum in copenhagen" the city alone is not the answer.
  const onlyCityWanted = exact.cities.length > 0 && !place;
  if (found || onlyCityWanted || exact.error !== null) return exact;

  try {
    const similar = await collect(true, [
      exact.cities.length > 0 ? Promise.resolve(exact.cities) : searchCities(place ? [place] : [...new Set([text, ...distinctive])], lang, true),
      searchSimilarMuseums(parts),
      searchExhibitions(distinctive, true),
    ]);
    // A city that was spelt correctly is not a mere resemblance.
    const onlyExactCity = exact.cities.length > 0 && similar.museums.length + similar.exhibitions.length === 0;
    return onlyExactCity ? { ...exact, error: similar.error } : similar;
  } catch (error) {
    return { ...exact, error };
  }
}

export interface NearbyVenue extends Named {
  distanceKm: number;
  exhibitionCount: number;
}

export interface NearbyExhibition extends ExhibitionBase {
  distanceKm: number;
}

export interface NearbyResults {
  running: NearbyExhibition[];
  venues: NearbyVenue[];
}

/**
 * Sends only the coarsened position; the exact distance is computed on the device.
 * Names are requested before filtering by distance, because the choice itself would give the position away.
 */
export async function fetchNearby(position: Position, radiusKm: number, today = todayIso()): Promise<NearbyResults> {
  const center = coarsen(position);
  const reach = radiusKm + COARSENING_ERROR_KM;
  const [rows, recent] = await Promise.all([
    sparql(q.nearbyVenuesQuery(center, reach)),
    // The museums alone are still useful, and lead to the same exhibitions.
    fetchBases(q.recentlyNearby(center, reach, Number(today.slice(0, 4)))).catch(() => []),
  ]);
  const found = rows.flatMap((row) => {
    const id = qidOf(row, "venue");
    const location = parsePoint(row.location?.value);
    return id && location
      ? [{ id, distanceKm: distanceKm(position, location), exhibitionCount: Number(row.count?.value ?? 0) }]
      : [];
  });
  const names = await fetchNames(found.map(({ id }) => id));
  const venues = found
    .filter((venue) => venue.distanceKm <= radiusKm)
    .map((venue) => ({ ...venue, labels: names(venue.id).labels }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
  const running = recent
    .filter((exhibition) => phaseOf(exhibition, today) === "running")
    .flatMap((exhibition) => {
      // Sorted, so the first one is the nearest stop of a touring exhibition.
      const nearest = venues.find(({ id }) => exhibition.venues.some((venue) => venue.id === id));
      return nearest ? [{ ...exhibition, distanceKm: nearest.distanceKm }] : [];
    })
    .sort((a, b) => a.distanceKm - b.distanceKm);
  return { running, venues };
}

/** All running exhibitions worldwide. There are few enough to compare them with the visits on the device. */
export async function fetchCurrent(today = todayIso()): Promise<CurrentExhibition[]> {
  const bases = await fetchBases(q.recentlyAnywhere(Number(today.slice(0, 4))), (raw) =>
    isCurrent(raw, today) || (phaseOf(raw, today) === "upcoming" && isTemporary(raw)));
  if (bases.length === 0) return [];
  const venueIds = unite(bases.map(({ venues }) => venues.map(({ id }) => id)));
  const [connections, locations] = await Promise.all([
    Promise.all(chunk(bases.map(({ id }) => id), LABEL_CHUNK).map((part) => sparql(q.connectionsQuery(part)))),
    Promise.all(chunk(venueIds, LABEL_CHUNK).map((part) => sparql(q.locationsQuery(part)))),
  ]);
  const places = locations.flat().map((row) => ({
    venue: qidOf(row, "item"), country: qidOf(row, "country"), position: parsePoint(row.location?.value),
  }));
  const related = bases.map((base) => {
    const own = connections.flat().filter((row) => qidOf(row, "item") === base.id);
    const ids = (kind: string) =>
      [...new Set(own.flatMap((row) => (row.kind?.value === kind ? qidOf(row, "value") ?? [] : [])))];
    return { workIds: ids("work"), creatorIds: ids("creator"), subjectIds: ids("subject") };
  });
  const { people, movementsOf } = await fetchTraits(related.flatMap((of) => [...of.creatorIds, ...of.subjectIds]));
  // Groups count as artists too; what an exhibition is about only if it is a person.
  const artists = related.map((of) =>
    unite([of.creatorIds, of.subjectIds.filter((id) => people.has(id))]).filter(isIdentifiable));
  const everyone = unite(artists);
  const [names, companyRows] = await Promise.all([
    fetchNames([...places.flatMap(({ country }) => country ?? []), ...everyone, ...everyone.flatMap(movementsOf)]),
    everyone.length > 0 ? sparql(q.companyQuery(everyone)) : [],
  ]);
  const company = companyRows.flatMap((row) => {
    const artistId = qidOf(row, "item");
    const withId = qidOf(row, "other");
    return artistId && withId ? [{ artistId, withId, shows: Number(row.shows?.value ?? 0) }] : [];
  });
  return bases.map((base, i) => {
    const own = artists[i]!;
    const here = places.filter(({ venue }) => base.venues.some(({ id }) => id === venue));
    return {
      base,
      ...related[i]!,
      artists: own.map((id) => ({ ...named(id, names), movementIds: movementsOf(id) })),
      movements: unite(own.map(movementsOf)).map((id) => named(id, names)),
      company: company.filter(({ artistId }) => own.includes(artistId)),
      countries: unite([here.flatMap(({ country }) => country ?? [])]).map((id) => named(id, names)),
      positions: here.flatMap(({ position }) => position ?? []),
    };
  });
}

export interface Details {
  exhibitions: Exhibition[];
  works: Work[];
  creators: Creator[];
  /** Merged entries: old id to new id. */
  redirects: Map<Qid, Qid>;
  /** Entries that no longer exist. */
  missing: Set<Qid>;
}

export async function fetchDetails(requested: Qid[], now = new Date()): Promise<Details> {
  const { redirects, missing } = parseResolved(await sparql(q.resolveQuery(requested)));
  const ids = [...new Set(requested.map((id) => redirects.get(id) ?? id))].filter((id) => !missing.has(id));
  if (ids.length === 0) return { exhibitions: [], works: [], creators: [], redirects, missing };

  const [baseRows, workRows, creatorRows] = await Promise.all([
    sparql(q.exhibitionsQuery(q.withIds(ids))),
    sparql(q.worksQuery(ids)),
    sparql(q.creatorsQuery(ids)),
  ]);
  const bases = parseExhibitions(baseRows);
  const { works, byExhibition } = parseWorks(workRows);
  const direct = parseCreators(creatorRows);

  const creatorIds = new Set([
    ...[...direct.values()].flat(),
    ...[...works.values()].flatMap((work) => work.creatorIds),
  ]);
  const [infos, { movementsOf }] = await Promise.all([
    fetchInfo(bases.flatMap((ex) => [ex.id, ...ex.venueIds])), fetchTraits(creatorIds),
  ]);
  const names = await fetchNames([
    ...[...infos.values()].flatMap((info) => [...info.subjectIds, ...info.curatorIds, ...info.organizerIds]),
    ...bases.flatMap((ex) => [ex.id, ...ex.venueIds]),
    ...[...works.values()].flatMap((work) => [work.id, ...work.collectionIds]),
    ...creatorIds,
  ]);

  return {
    redirects,
    missing,
    exhibitions: bases.map(({ venueIds, ...ex }) => {
      const workIds = byExhibition.get(ex.id) ?? [];
      const info = infos.get(ex.id);
      return {
        ...ex,
        labels: names(ex.id).labels,
        venues: venueIds.map((id) => named(id, names)),
        extra: {
          info: plainInfo(info),
          subjects: info?.subjectIds.map((id) => named(id, names)) ?? [],
          curators: info?.curatorIds.map((id) => named(id, names)) ?? [],
          organizers: info?.organizerIds.map((id) => named(id, names)) ?? [],
          venues: Object.fromEntries(venueIds.map((id) => [id, plainInfo(infos.get(id))])),
        },
        workIds,
        creatorIds: [
          ...new Set([
            ...(direct.get(ex.id) ?? []),
            ...workIds.flatMap((id) => works.get(id)?.creatorIds ?? []),
          ]),
        ],
        detailsFetchedAt: now.toISOString(),
      };
    }),
    works: [...works.values()].map(({ id, creatorIds: ids, collectionIds, inception, imageFile }) => ({
      id,
      labels: names(id).labels,
      searchTitles: names(id).all,
      creatorIds: ids,
      inception,
      imageFile,
      collections: collectionIds.map((collection) => named(collection, names)),
    })),
    creators: [...creatorIds].map((id) => ({ id, labels: names(id).labels, searchNames: names(id).all, movementIds: movementsOf(id) })),
  };
}

export type FetchedWork = Omit<WorkDetails, "exhibitionIds" | "fetchedAt"> & { exhibitions: ExhibitionBase[] };

/** Null if the entry no longer exists. The returned id differs if it was merged into another one. */
export async function fetchWork(requested: Qid): Promise<FetchedWork | null> {
  const { redirects, missing } = parseResolved(await sparql(q.resolveQuery([requested])));
  if (missing.has(requested)) return null;
  const id = redirects.get(requested) ?? requested;

  const loadOwn = async () => {
    const { file, size, inception, ...raw } = parseWorkDetails(await sparql(q.workQuery(id)));
    const depictsIds = raw.depictsIds.slice(0, MAX_DEPICTED);
    // A Commons outage must not take the page down.
    const [names, pictures] = await Promise.all([
      fetchNames([id, ...raw.creatorIds, ...raw.materialIds, ...depictsIds, ...raw.collectionIds]),
      fetchPictures(file ? [file] : [], 960).catch(() => null),
    ]);
    const all = (ids: Qid[]) => ids.map((item) => named(item, names));
    return {
      labels: names(id).labels, size, inception,
      creators: all(raw.creatorIds), materials: all(raw.materialIds), depicts: all(depictsIds), collections: all(raw.collectionIds),
      picture: (file && pictures?.get(file)) || null,
      pictureFailed: pictures === null,
    };
  };
  const [own, exhibitions, info] = await Promise.all([loadOwn(), fetchBases(q.withWork(id)), fetchInfo([id])]);
  return { id, ...own, exhibitions, info: plainInfo(info.get(id)) };
}

export type ArtistDetails = Omit<Artist, "exhibitionIds" | "fetchedAt"> & { exhibitions: ExhibitionBase[] };

/** Null if the entry no longer exists. The returned id differs if it was merged into another one. */
export async function fetchArtist(requested: Qid): Promise<ArtistDetails | null> {
  const { redirects, missing } = parseResolved(await sparql(q.resolveQuery([requested])));
  if (missing.has(requested)) return null;
  const id = redirects.get(requested) ?? requested;

  const loadWorks = async () => {
    const raw = (await Promise.all([
      sparql(q.picturedWorksQuery(id, MAX_PICTURED_WORKS)), sparql(q.unpicturedWorksQuery(id, MAX_UNPICTURED_WORKS)),
    ])).flatMap(parseArtistWorks);
    // A Commons outage must not take the page down.
    const [names, pictures] = await Promise.all([
      fetchNames([id, ...raw.map((work) => work.id)]),
      fetchPictures(raw.flatMap(({ file }) => file || []), 500).catch(() => null),
    ]);
    return {
      labels: names(id).labels,
      picturesFailed: pictures === null,
      works: raw.map(({ file, ...work }) => ({
        ...work, labels: names(work.id).labels, picture: pictures?.get(file) ?? null,
      })),
    };
  };
  const [own, exhibitions, info, life, count] = await Promise.all([
    loadWorks(),
    fetchBases(q.withArtist(id)),
    fetchInfo([id]),
    sparql(q.lifeQuery(id)),
    sparql(q.workCountQuery(id)),
  ]);
  return {
    id, ...own, exhibitions,
    info: plainInfo(info.get(id)),
    birth: earliestOf(life, "birth"),
    death: earliestOf(life, "death"),
    workCount: Number(count[0]?.count?.value ?? 0),
  };
}
