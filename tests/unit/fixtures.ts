// Invented sample data, for tests only.
import type { Creator, Exhibition, FuzzyDate, Qid, Visit, Work } from "../../src/domain/types";
import type { Library } from "../../src/domain/sightings";

export const date = (value: string | null): FuzzyDate => ({
  value,
  precision: value === null ? "unknown" : value.length === 4 ? "year" : value.length === 7 ? "month" : "day",
});

export const exhibition = (id: Qid, over: Partial<Exhibition> = {}): Exhibition => ({
  id, labels: { de: `Ausstellung ${id}` }, venues: [], start: date(null), end: date(null), extra: null,
  workIds: [], creatorIds: [], detailsFetchedAt: "2026-01-01T00:00:00.000Z", ...over,
});

export const work = (id: Qid, titles: string[], creatorIds: Qid[]): Work => ({
  id, labels: { de: titles[0] ?? "" }, searchTitles: titles, creatorIds, inception: date(null), collections: [], imageFile: null,
});

export const creator = (id: Qid, ...names: string[]): Creator => ({
  id, labels: { de: names[0] ?? "" }, searchNames: names, movementIds: [],
});

export const visit = (id: string, exhibitionId: Qid, day: string | null): Visit => ({
  id, exhibitionId, venueId: null, date: date(day), titleSnapshot: "Titel", venueSnapshot: "Museum",
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
});

const byId = <T extends { id: Qid }>(items: T[]) => new Map(items.map((item) => [item.id, item]));

export const library = (visits: Visit[], exhibitions: Exhibition[], works: Work[], creators: Creator[]): Library => ({
  visits, exhibitions: byId(exhibitions), works: byId(works), creators: byId(creators),
});

export const sample = () =>
  library(
    [visit("v1", "Q1", "2024-03"), visit("v2", "Q2", "2026-03-14"), visit("v3", "Q3", null)],
    [
      exhibition("Q1", { workIds: ["Q11", "Q12"], creatorIds: ["Q21"] }),
      exhibition("Q2", { workIds: ["Q11", "Q13"], creatorIds: ["Q21", "Q22", "Q23"] }),
      exhibition("Q3", { workIds: ["Q14"], creatorIds: ["Q4233718", "Q23"] }),
    ],
    [
      work("Q11", ["Apfelkorb", "Le Panier de pommes", "The Basket of Apples"], ["Q21"]),
      work("Q12", ["Badende", "Les Grandes Baigneuses"], ["Q21"]),
      work("Q13", ["Stillleben mit Äpfeln"], ["Q22"]),
      work("Q14", ["Heilige"], ["Q4233718"]),
    ],
    [
      creator("Q21", "Paul Cézanne", "P. Cezanne"),
      creator("Q22", "Émilie Beispiel", "Milla Alias"),
      creator("Q23", "Nora Ohnewerk"),
      creator("Q4233718", "Anonym"),
    ],
  );
