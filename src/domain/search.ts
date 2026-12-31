import { indexSightings, isIdentifiable, type Library, type SightingIndex } from "./sightings";
import { normalize, tokenize } from "./text";
import type { Creator, Qid, Visit, Work } from "./types";

export const MIN_QUERY_LENGTH = 2;

export interface WorkHit {
  work: Work;
  creators: Creator[];
  visits: Visit[];
}

export interface CreatorHit {
  creator: Creator;
  /** Listed works by this creator from the visited exhibitions. */
  works: WorkHit[];
  /** Visits where the creator was represented but none of their works is listed. */
  visitsWithoutWorks: Visit[];
}

export interface SearchResult {
  /** Without the works that are already listed below their artist in `creators`. */
  works: WorkHit[];
  creators: CreatorHit[];
  /** True if only part of the query matched, e.g. a known name plus an unknown title. */
  partial: boolean;
}

const toWorkHit = (work: Work, library: Library, index: SightingIndex): WorkHit => ({
  work,
  creators: work.creatorIds.flatMap((id) => library.creators.get(id) ?? []),
  visits: index.byWork.get(work.id) ?? [],
});

function toCreatorHit(creator: Creator, library: Library, index: SightingIndex): CreatorHit {
  const works = [...index.byWork.keys()]
    .flatMap((id) => library.works.get(id) ?? [])
    .filter((work) => work.creatorIds.includes(creator.id))
    .map((work) => toWorkHit(work, library, index));
  const covered = new Set(works.flatMap(({ visits }) => visits.map((visit) => visit.exhibitionId)));
  return {
    creator,
    works,
    visitsWithoutWorks: (index.byCreator.get(creator.id) ?? []).filter(
      (visit) => !covered.has(visit.exhibitionId),
    ),
  };
}

/** Where someone turned up in the visited exhibitions; null if nowhere. */
export function findEncounters(id: Qid, library: Library): CreatorHit | null {
  const creator = library.creators.get(id);
  const index = indexSightings(library);
  return creator && isIdentifiable(id) && index.byCreator.has(id) ? toCreatorHit(creator, library, index) : null;
}

/** From this score on, a name matches from the start of a word and not just somewhere inside. */
const WORD_START = 2;

/** 0 = no match; higher is better. */
function score(names: string[], query: string, tokens: string[]): number {
  let best = 0;
  for (const name of names) {
    if (name === query) return 4;
    if (name.startsWith(query)) best = Math.max(best, 3);
    else if (` ${name}`.includes(` ${query}`)) best = Math.max(best, 2);
    else if (tokens.every((token) => name.includes(token))) best = Math.max(best, 1);
  }
  return best;
}

export function search(input: string, library: Library): SearchResult {
  const query = normalize(input);
  const tokens = tokenize(input);
  if (query.length < MIN_QUERY_LENGTH) return { works: [], creators: [], partial: false };

  const index = indexSightings(library);
  const { byWork, byCreator } = index;

  const names = new Map<Qid, string[]>();
  for (const id of byCreator.keys()) {
    names.set(id, (library.creators.get(id)?.searchNames ?? []).map(normalize));
  }

  const works: { hit: WorkHit; rank: number }[] = [];
  for (const id of byWork.keys()) {
    const work = library.works.get(id);
    if (!work) continue;
    const titles = work.searchTitles.map(normalize);
    let rank = score(titles, query, tokens);
    if (rank === 0) {
      // "feininger dom": every word must match, and at least one must be in the title.
      const inTitle = (token: string) => titles.some((title) => title.includes(token));
      const inName = (token: string) =>
        work.creatorIds.some((cid) => names.get(cid)?.some((name) => name.includes(token)));
      if (tokens.some((t) => inTitle(t) && !inName(t)) && tokens.every((t) => inTitle(t) || inName(t))) {
        rank = 1;
      }
    }
    if (rank > 0) works.push({ hit: toWorkHit(work, library, index), rank });
  }
  works.sort((a, b) => b.rank - a.rank);

  const identifiable = [...names].filter(([id]) => isIdentifiable(id));
  let matches = identifiable
    .map(([id, list]) => ({ id, rank: score(list, query, tokens) }))
    .filter(({ rank }) => rank > 0);

  let partial = false;
  if (works.length === 0 && matches.length === 0 && tokens.length > 1) {
    // Nothing matches everything: fall back to creators whose name contains whole words of it.
    const significant = tokens.filter((token) => token.length >= 3);
    const counted = identifiable
      .map(([id, list]) => ({
        id,
        rank: Math.max(
          0,
          ...list.map((name) => {
            const words = name.split(" ");
            return significant.filter((token) => words.includes(token)).length;
          }),
        ),
      }))
      .filter(({ rank }) => rank > 0);
    const best = Math.max(0, ...counted.map(({ rank }) => rank));
    matches = counted.filter(({ rank }) => rank === best);
    partial = matches.length > 0;
  }
  matches.sort((a, b) => b.rank - a.rank);

  // An artist found by name lists all their works, so a title with the same name in it is not shown twice.
  // A chance match inside a name does not hide the title.
  const found = new Set(matches.filter(({ rank }) => rank >= WORD_START).map(({ id }) => id));
  const rankOf = new Map(works.map(({ hit, rank }) => [hit.work.id, rank]));
  const byTitle = (a: WorkHit, b: WorkHit) => (rankOf.get(b.work.id) ?? 0) - (rankOf.get(a.work.id) ?? 0);
  return {
    works: works.map(({ hit }) => hit).filter(({ work }) => !work.creatorIds.some((id) => found.has(id))),
    creators: matches.flatMap(({ id }) => {
      const creator = library.creators.get(id);
      if (!creator) return [];
      const hit = toCreatorHit(creator, library, index);
      return [{ ...hit, works: hit.works.sort(byTitle) }];
    }),
    partial,
  };
}
