import { DAY_TRIP_KM, MIN_SCORE } from "../config";
import { filterByNames, isCurrent, phaseOf } from "./exhibitions";
import { dateRange } from "./fuzzyDate";
import { normalize } from "./text";
import { distanceKm, type Position } from "./geo";
import { isIdentifiable, sortVisits, type Library } from "./sightings";
import type { CurrentExhibition, Exhibition, Named, Qid, Visit } from "./types";

/** Only the strongest is shown, so that every recommendation has one clear reason. */
export type Reason =
  /** People and works seen on that visit. */
  | { kind: "known"; items: Named[]; visit: Visit }
  /** A subject or movement that shaped that visit too. */
  | { kind: "like"; items: Named[]; visit: Visit }
  /** Someone who was shown together with someone seen before. */
  | { kind: "company"; artist: Named; with: Named; shows: number };

export interface Suggestion extends CurrentExhibition {
  reason: Reason | null;
  /** How much it has in common with the visits, regardless of distance. */
  strength: number;
  atKnownMuseum: boolean;
}

/** They fit half of all exhibitions: art, painting, contemporary art, the 20th century and the like. */
const TOO_BROAD: ReadonlySet<Qid> = new Set<Qid>([
  "Q735", "Q36649", "Q11629", "Q3305213", "Q11634", "Q860861", "Q93184", "Q186030", "Q38166", "Q50637", "Q667276", "Q464980",
  "Q193495", "Q6955", "Q6927", "Q6939",
]);

/** A movement counts if it shaped a visit or came up several times, and if it shapes the exhibition too. */
const MIN_SHARE = 0.25;
const MIN_ARTISTS = 3;

interface Seen {
  visit: Visit;
  exhibition: Exhibition;
  items: Map<Qid, Named>;
  subjects: Map<Qid, Named>;
  /** Artists per movement. */
  movements: Map<Qid, number>;
}

const byId = (items: Named[]) => new Map(items.map((item) => [item.id, item]));

function countBy(ids: Qid[]): Map<Qid, number> {
  const counts = new Map<Qid, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
}

/** Newest visit first, each exhibition once. */
function seenIn({ visits, exhibitions, works, creators }: Library): Seen[] {
  const done = new Set<Qid>();
  return sortVisits(visits, exhibitions).flatMap((visit) => {
    const exhibition = exhibitions.get(visit.exhibitionId);
    if (!exhibition || done.has(exhibition.id)) return [];
    done.add(exhibition.id);
    const people = exhibition.creatorIds.filter(isIdentifiable).flatMap((id) => creators.get(id) ?? []);
    return [{
      visit, exhibition,
      items: byId([...people, ...exhibition.workIds.flatMap((id) => works.get(id) ?? [])]),
      subjects: byId(exhibition.extra?.subjects.filter(({ id }) => !TOO_BROAD.has(id)) ?? []),
      movements: countBy(people.flatMap(({ movementIds }) => movementIds)),
    }];
  });
}

/** One name among many says less than a solo exhibition. */
const focus = (size: number, weight: number) => Math.max(1, size) ** -weight;

/** Every reason there is, with its weight. */
function reasonsFor({ workIds, creatorIds, subjectIds, artists, movements, company }: CurrentExhibition, seen: Seen[]) {
  const reasons: { weight: number; reason: Reason }[] = [];
  // An exhibition about someone often records the person as its subject only.
  const related = [...new Set([...creatorIds, ...workIds, ...subjectIds])];
  const known = new Map<Qid, Named>();
  const artistsBefore = countBy(seen.flatMap((of) => [...of.movements].flatMap(([id, count]) => Array<Qid>(count).fill(id))));

  for (const { visit, exhibition, items, subjects, movements: before } of seen) {
    items.forEach((item, id) => known.set(id, item));
    const size = exhibition.creatorIds.length;
    const shared = related.flatMap((id) => items.get(id) ?? []);
    if (shared.length > 0) {
      const weight = 3 * focus(artists.length, 0.3) * focus(size, 0.1) * Math.min(1.5, 1 + 0.15 * (shared.length - 1));
      reasons.push({ weight, reason: { kind: "known", items: shared, visit } });
    }
    const common = subjectIds.flatMap((id) => subjects.get(id) ?? []);
    if (common.length > 0) reasons.push({ weight: 2.2, reason: { kind: "like", items: common, visit } });
    for (const movement of movements) {
      const count = before.get(movement.id) ?? 0;
      const share = artists.filter(({ movementIds }) => movementIds.includes(movement.id)).length / artists.length;
      const shareBefore = count / Math.max(1, size);
      const typical = shareBefore >= MIN_SHARE || (artistsBefore.get(movement.id) ?? 0) >= MIN_ARTISTS;
      if (TOO_BROAD.has(movement.id) || count === 0 || !typical || share < MIN_SHARE) continue;
      const weight = 2 * Math.sqrt(share * Math.min(1, 2 * shareBefore));
      reasons.push({ weight, reason: { kind: "like", items: [movement], visit } });
    }
  }
  for (const { artistId, withId, shows } of company) {
    const artist = artists.find(({ id }) => id === artistId);
    const other = known.get(withId);
    if (!artist || !other || known.has(artistId)) continue;
    const weight = 1.5 * Math.sqrt(Math.min(1, shows / 4)) * focus(artists.length, 0.3);
    reasons.push({ weight, reason: { kind: "company", artist, with: other, shows } });
  }
  return reasons.sort((a, b) => b.weight - a.weight);
}

/** Wikidata sometimes has two entries for one exhibition: same dates, same venues, and a common topic or beginning of the title. */
function isSame(a: CurrentExhibition, b: CurrentExhibition): boolean {
  const frame = ({ base }: CurrentExhibition) =>
    [base.start.value, base.end.value, ...base.venues.map(({ id }) => id).sort()].join(" ");
  if (a.base.venues.length === 0 || frame(a) !== frame(b)) return false;
  const related = ({ creatorIds, workIds, subjectIds }: CurrentExhibition) => [...creatorIds, ...workIds, ...subjectIds];
  const openings = ({ base }: CurrentExhibition) =>
    Object.values(base.labels).map((label) => normalize(label).split(" ").slice(0, 3).join(" "));
  return related(a).some((id) => related(b).includes(id)) || openings(a).some((text) => openings(b).includes(text));
}

const visitedIn = ({ visits }: Library) => new Set(visits.map(({ exhibitionId }) => exhibitionId));

/** Visits to an exhibition at several places do not always say where. */
const museumsIn = ({ visits, exhibitions }: Library) => new Set(visits.flatMap(({ venueId, exhibitionId }) => {
  const venues = exhibitions.get(exhibitionId)?.venues ?? [];
  return venueId ?? (venues.length === 1 ? venues[0]!.id : []);
}));

/** Everything running or still to come, each exhibition once: what ends first comes first. Visited ones have no reason. */
function listOpen(current: CurrentExhibition[], library: Library, today: string): Suggestion[] {
  const seen = seenIn(library);
  const visited = visitedIn(library);
  const museums = museumsIn(library);
  const end = ({ base }: Suggestion) => dateRange(base.end)?.last ?? "";
  const open = current
    .filter(({ base }) => isCurrent(base, today) || phaseOf(base, today) === "upcoming")
    // The visited one of two entries comes first and stands for both.
    .sort((a, b) => Number(visited.has(b.base.id)) - Number(visited.has(a.base.id)));
  return open
    .filter((exhibition, i) => !open.slice(0, i).some((earlier) => isSame(earlier, exhibition)))
    .map((exhibition) => {
      const [best, ...more] = visited.has(exhibition.base.id) ? [] : reasonsFor(exhibition, seen);
      return {
        ...exhibition,
        reason: best?.reason ?? null,
        strength: best ? best.weight + 0.3 * more.slice(0, 2).reduce((sum, { weight }) => sum + weight, 0) : 0,
        atKnownMuseum: exhibition.base.venues.some(({ id }) => museums.has(id)),
      };
    })
    .sort((a, b) => end(a).localeCompare(end(b)));
}

/** So many days before its end, only those nearby still make it. */
const LAST_DAYS = 3;
/** Assumed if the place is not recorded: such an exhibition should neither win nor vanish. */
const UNKNOWN_KM = 400;

export interface Discovery {
  /** All running ones, including visited ones. */
  all: Suggestion[];
  /** Best first: what has most in common with the visits, and is not too far for that. */
  matches: Suggestion[];
  /** Running within a day trip, nearest first. Empty without a position. */
  nearby: Suggestion[];
  /** One nearby that has nothing to do with the visits, for a change. */
  fresh: Suggestion | null;
  /** Another one would take its place. */
  moreFresh: boolean;
  /** In km; null if unknown. */
  distance: (id: Qid) => number | null;
}

/** Best first, but the same reason again and again counts a little less each time. */
function varied(rated: { item: Suggestion; score: number }[]): Suggestion[] {
  const left = [...rated];
  const used = new Map<Qid, number>();
  const result: Suggestion[] = [];
  const topic = ({ reason }: Suggestion) => (reason?.kind === "company" ? reason.with.id : reason!.items[0]!.id);
  const value = ({ item, score }: (typeof rated)[number]) => score * 0.8 ** (used.get(topic(item)) ?? 0);
  while (left.length > 0) {
    const next = left.reduce((best, other) => (value(other) > value(best) ? other : best));
    left.splice(left.indexOf(next), 1);
    used.set(topic(next.item), (used.get(topic(next.item)) ?? 0) + 1);
    result.push(next.item);
  }
  return result;
}

/** Like a stack of cards: what was pushed back comes last, and what has been there longest returns first. */
const pushedLast = (items: Suggestion[], pushedBack: Qid[]): Suggestion[] => {
  const place = ({ base }: Suggestion) => pushedBack.indexOf(base.id);
  return [...items].sort((a, b) => place(a) - place(b));
};

export function discover(
  current: CurrentExhibition[], library: Library, today: string, position: Position | null, pushedBack: Qid[] = [],
): Discovery {
  const open = listOpen(current, library, today);
  const visited = visitedIn(library);
  const distances = new Map(open.map((item) => [item.base.id, position && distanceTo(item, position)]));
  const distance = (id: Qid) => distances.get(id) ?? null;
  const km = ({ base }: Suggestion) => distance(base.id) ?? Infinity;

  const score = (item: Suggestion) => {
    const away = distance(item.base.id) ?? UNKNOWN_KM;
    // Being close helps, but something outstanding is worth a longer journey.
    const closeness = position ? 0.4 + 0.6 * Math.exp(-away / 200) : 1;
    const daysTo = (day: string | undefined) => (day ? (Date.parse(day) - Date.parse(today)) / 86_400_000 : 0);
    const tooLate = daysTo(dateRange(item.base.end)?.last) <= LAST_DAYS && !(km(item) <= DAY_TRIP_KM);
    // What opens in autumn is not what to see next.
    const wait = Math.max(0, daysTo(dateRange(item.base.start)?.first));
    return (item.strength * closeness * (tooLate ? 0.5 : 1)) / (1 + wait / 180);
  };
  const isNew = ({ base }: Suggestion) => !visited.has(base.id);
  const all = open.filter(({ base }) => isCurrent(base, today));
  const nearby = all.filter((item) => isNew(item) && km(item) <= DAY_TRIP_KM).sort((a, b) => km(a) - km(b));
  const fresh = library.visits.length === 0 ? [] : pushedLast(
    nearby.filter(({ reason }) => !reason).sort((a, b) => Number(a.atKnownMuseum) - Number(b.atKnownMuseum)), pushedBack,
  );
  return {
    all, nearby, distance,
    // Varied first, so that pushing one back does not reorder the others.
    matches: pushedLast(varied(open
      .filter((item) => isNew(item) && item.reason)
      .map((item) => ({ item, score: score(item) }))
      .filter((rated) => rated.score >= MIN_SCORE)), pushedBack),
    fresh: fresh[0] ?? null,
    moreFresh: fresh.length > 1,
  };
}

/** Those Wikidata says most about, for when nothing else can be recommended. */
export const bestRecorded = (items: Suggestion[], count: number): Suggestion[] =>
  [...items].sort((a, b) => b.creatorIds.length + b.workIds.length - a.creatorIds.length - a.workIds.length).slice(0, count);

const namesIn = (reason: Reason | null): Named[] =>
  !reason ? [] : reason.kind === "company" ? [reason.artist, reason.with] : reason.items;

/** Searches everything a row shows by name. */
export const filterSuggestions = (items: Suggestion[], input: string): Suggestion[] =>
  filterByNames(items, input, ({ base, countries, reason }) => [base, ...base.venues, ...countries, ...namesIn(reason)]);

/** One group per country, by name; what has no recorded country comes last. A show in two countries is in both. */
export function groupByCountry(items: Suggestion[], compare: (a: Named, b: Named) => number) {
  const countries = new Map(items.flatMap((item) => item.countries.map((country) => [country.id, country] as const)));
  const groups: { country: Named | null; items: Suggestion[] }[] = [...countries.values()].sort(compare).map((country) => ({
    country,
    items: items.filter((item) => item.countries.some(({ id }) => id === country.id)),
  }));
  const rest = items.filter((item) => item.countries.length === 0);
  return rest.length > 0 ? [...groups, { country: null, items: rest }] : groups;
}

/** To the nearest venue; null if no venue has a recorded position. */
export function distanceTo({ positions }: CurrentExhibition, from: Position): number | null {
  return positions.length > 0 ? Math.min(...positions.map((position) => distanceKm(from, position))) : null;
}
