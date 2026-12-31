import { visitWindow } from "./exhibitions";
import { compareNewestFirst, todayIso } from "./fuzzyDate";
import type { Creator, Exhibition, FuzzyDate, Qid, Visit, Work } from "./types";

/** Everything the search and matching logic needs, as plain data. */
export interface Library {
  visits: Visit[];
  exhibitions: Map<Qid, Exhibition>;
  works: Map<Qid, Work>;
  creators: Map<Qid, Creator>;
}

/** "Anonymous" is not one person, so shared anonymous works prove nothing. */
const NOT_A_PERSON: ReadonlySet<Qid> = new Set<Qid>(["Q4233718"]);
export const isIdentifiable = (creatorId: Qid) => !NOT_A_PERSON.has(creatorId);

/** Newest first. A forgotten date is replaced by the exhibition's period; without one, the visit comes last. */
export function sortVisits(visits: Visit[], exhibitions: Library["exhibitions"], today = todayIso()): Visit[] {
  const dateOf = ({ date, exhibitionId }: Visit): FuzzyDate => {
    const exhibition = exhibitions.get(exhibitionId);
    const window = date.value === null && exhibition ? visitWindow(exhibition, today) : null;
    return window ? (window.end.value === null ? window.start : window.end) : date;
  };
  return [...visits].sort(
    (a, b) => compareNewestFirst(dateOf(a), dateOf(b)) || b.createdAt.localeCompare(a.createdAt),
  );
}

/** The exhibition someone checked in to last today. Tomorrow it is an ordinary visit. */
export function currentVisit(visits: Visit[], today: string): Visit | null {
  return visits
    .filter(({ date }) => date.value === today)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

export interface SightingIndex {
  /** Visits in which a work was listed, newest first. */
  byWork: Map<Qid, Visit[]>;
  /** Visits in which a creator was represented, newest first. */
  byCreator: Map<Qid, Visit[]>;
}

export function indexSightings(library: Library, except?: Qid): SightingIndex {
  const byWork = new Map<Qid, Visit[]>();
  const byCreator = new Map<Qid, Visit[]>();
  const add = (map: Map<Qid, Visit[]>, key: Qid, visit: Visit) => {
    const list = map.get(key);
    if (list) list.push(visit);
    else map.set(key, [visit]);
  };
  for (const visit of sortVisits(library.visits, library.exhibitions)) {
    if (visit.exhibitionId === except) continue;
    const exhibition = library.exhibitions.get(visit.exhibitionId);
    if (!exhibition) continue;
    for (const id of new Set(exhibition.workIds)) add(byWork, id, visit);
    for (const id of new Set(exhibition.creatorIds)) add(byCreator, id, visit);
  }
  return { byWork, byCreator };
}

/** Puts items from the same visits together, so that a visit is shown once and not per item. Keeps the order. */
export function groupByVisits<T extends { visits: Visit[] }>(items: T[]): { key: string; visits: Visit[]; items: T[] }[] {
  const groups = new Map<string, { key: string; visits: Visit[]; items: T[] }>();
  for (const item of items) {
    const key = item.visits.map(({ id }) => id).join(" ");
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { key, visits: item.visits, items: [item] });
  }
  return [...groups.values()];
}
