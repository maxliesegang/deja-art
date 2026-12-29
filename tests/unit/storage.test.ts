import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { clearCache, clearEverything, db, importVisits, loadLibrary, recentCities, saveBases, saveDetails, savePlace } from "../../src/storage/db";
import { emptyInfo } from "../../src/wikidata/parse";
import { creator, exhibition, visit, work } from "./fixtures";

beforeEach(clearEverything);

const none = { works: [], creators: [], redirects: new Map(), missing: new Set<never>() };

it("clears the cache without touching visits", async () => {
  await db.visits.add(visit("a", "Q1", "2026"));
  await saveDetails({ ...none, exhibitions: [exhibition("Q1")] });
  await clearCache();
  expect(await db.exhibitions.count()).toBe(0);
  expect(await db.visits.count()).toBe(1);
});

it("imports once, however often the file is read", async () => {
  await db.visits.add({ ...visit("a", "Q1", "2026"), titleSnapshot: "vorhanden" });
  const file = [visit("a", "Q1", "2020"), visit("b", "Q2", null), visit("b", "Q2", null)];
  expect(await importVisits(file)).toEqual({ added: 1, skipped: 2 });
  expect(await importVisits(file)).toEqual({ added: 0, skipped: 3 });
  expect((await db.visits.get("a"))!.titleSnapshot).toBe("vorhanden");
});

it("moves visits of merged entries", async () => {
  await db.visits.add(visit("a", "Q1", "2026"));
  await db.exhibitions.add(exhibition("Q1"));
  await saveDetails({ ...none, exhibitions: [exhibition("Q2")], redirects: new Map([["Q1", "Q2"]]) });
  expect((await db.visits.get("a"))!.exhibitionId).toBe("Q2");
  expect(await db.exhibitions.get("Q1")).toBeUndefined();
});

it("keeps loaded works when a list is refreshed", async () => {
  await saveDetails({
    ...none, exhibitions: [exhibition("Q1", { workIds: ["Q10"], creatorIds: ["Q20"] })],
    works: [work("Q10", ["Werk"], ["Q20"])], creators: [creator("Q20", "Name")],
  });
  const { workIds: _w, creatorIds: _c, extra: _e, detailsFetchedAt: _d, ...base } = exhibition("Q1", { labels: { de: "Neu" } });
  await saveBases([base]);
  await db.visits.add(visit("a", "Q1", "2026"));
  const library = await loadLibrary();
  expect(library.exhibitions.get("Q1")).toMatchObject({ labels: { de: "Neu" }, workIds: ["Q10"] });
  expect(library.works.size).toBe(1);
  expect(library.creators.size).toBe(1);
});

it("offers cities as shortcuts, latest first, but no museums and no empty cities", async () => {
  const place = (name: string, count = 1) => ({
    labels: { de: name }, info: emptyInfo(), exhibitions: count ? [exhibition("Q1")] : [],
  });
  await savePlace("city", "Q10", place("Erste"));
  await savePlace("city", "Q11", place("Zweite"));
  await savePlace("city", "Q12", place("Leer", 0));
  await savePlace("museum", "Q13", place("Museum"));
  await db.places.update("city:Q10", { openedAt: "2990-01-01" });
  await savePlace("city", "Q10", place("Erste"));
  expect((await recentCities(5)).map(({ id }) => id)).toEqual(["Q10", "Q11"]);
  expect(await recentCities(1)).toHaveLength(1);
});
