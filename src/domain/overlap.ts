import { indexSightings, isIdentifiable, type Library } from "./sightings";
import type { Creator, Exhibition, Visit, Work } from "./types";

export interface Overlap {
  works: { work: Work; visits: Visit[] }[];
  creators: { creator: Creator; visits: Visit[] }[];
}

/** Works and creators of an exhibition that also appear in *other* visited exhibitions. */
export function findOverlap(exhibition: Exhibition, library: Library): Overlap {
  const index = indexSightings(library, exhibition.id);
  return {
    works: exhibition.workIds.flatMap((id) => {
      const work = library.works.get(id);
      const visits = index.byWork.get(id);
      return work && visits ? [{ work, visits }] : [];
    }),
    creators: exhibition.creatorIds.filter(isIdentifiable).flatMap((id) => {
      const creator = library.creators.get(id);
      const visits = index.byCreator.get(id);
      return creator && visits ? [{ creator, visits }] : [];
    }),
  };
}
