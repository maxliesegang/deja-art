import { filterByNames, isCurrent } from "./exhibitions";
import { dateRange } from "./fuzzyDate";
import { normalize } from "./text";
import { distanceKm, type Position } from "./geo";
import { isIdentifiable, type Library } from "./sightings";
import type { CurrentExhibition, Named, Qid } from "./types";

/** Strongest first. Only one is shown, so that every recommendation has one clear reason. */
const KINDS = ["known", "subject", "museum"] as const;

export interface Reason {
  kind: (typeof KINDS)[number];
  /** What the exhibition has in common with the visits; for "known" people first, then works. */
  items: Named[];
}

export interface Suggestion extends CurrentExhibition {
  reason: Reason | null;
}

function knownFrom({ visits, exhibitions, works, creators }: Library) {
  const visited = [...exhibitions.values()];
  const byId = (items: Named[]) => new Map(items.map((item) => [item.id, item]));
  return {
    works,
    creators: byId([...creators.values()].filter(({ id }) => isIdentifiable(id))),
    subjects: byId(visited.flatMap(({ extra }) => extra?.subjects ?? [])),
    museums: new Set(visits.map(({ venueId }) => venueId)),
  };
}

function reasonFor(exhibition: CurrentExhibition, known: ReturnType<typeof knownFrom>): Reason | null {
  const { base, workIds, creatorIds, subjectIds } = exhibition;
  // An exhibition about someone often records the person as its subject only.
  const related = [...new Set([...creatorIds, ...workIds, ...subjectIds])];
  const among = (items: ReadonlyMap<Qid, Named>) => related.flatMap((id) => items.get(id) ?? []);
  const seen = [...among(known.creators), ...among(known.works)];
  if (seen.length > 0) return { kind: "known", items: seen };
  const subjects = among(known.subjects);
  if (subjects.length > 0) return { kind: "subject", items: subjects };
  const museums = base.venues.filter(({ id }) => known.museums.has(id));
  return museums.length > 0 ? { kind: "museum", items: museums } : null;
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

/** Everything that is running, each exhibition once: what ends first comes first. Visited ones have no reason. */
export function listRunning(current: CurrentExhibition[], library: Library, today: string): Suggestion[] {
  const known = knownFrom(library);
  const visited = visitedIn(library);
  const end = ({ base }: Suggestion) => dateRange(base.end)?.last ?? "";
  const open = current
    .filter(({ base }) => isCurrent(base, today))
    // The visited one of two entries comes first and stands for both.
    .sort((a, b) => Number(visited.has(b.base.id)) - Number(visited.has(a.base.id)));
  return open
    .filter((exhibition, i) => !open.slice(0, i).some((earlier) => isSame(earlier, exhibition)))
    .map((exhibition) => ({ ...exhibition, reason: visited.has(exhibition.base.id) ? null : reasonFor(exhibition, known) }))
    .sort((a, b) => end(a).localeCompare(end(b)));
}

const visitedIn = ({ visits }: Library) => new Set(visits.map(({ exhibitionId }) => exhibitionId));

/** What is not visited yet: best match first, then in the order given. */
export function suggest(running: Suggestion[], library: Library): Suggestion[] {
  const visited = visitedIn(library);
  const rank = ({ reason }: Suggestion) => (reason ? KINDS.indexOf(reason.kind) : KINDS.length);
  return running
    .filter(({ base }) => !visited.has(base.id))
    .sort((a, b) => rank(a) - rank(b) || (b.reason?.items.length ?? 0) - (a.reason?.items.length ?? 0));
}

/** Searches everything a row shows by name. */
export const filterSuggestions = (items: Suggestion[], input: string): Suggestion[] =>
  filterByNames(items, input, ({ base, countries, reason }) => [base, ...base.venues, ...countries, ...(reason?.items ?? [])]);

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
