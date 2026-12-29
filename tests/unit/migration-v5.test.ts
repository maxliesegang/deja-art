import "fake-indexeddb/auto";
import Dexie from "dexie";
import { expect, it } from "vitest";
import { clearCache, db, saveWork } from "../../src/storage/db";
import { emptyInfo } from "../../src/wikidata/parse";
import { exhibition, visit, work } from "./fixtures";

it("keeps everything from version 4 and can then store work pages, which count as cache", async () => {
  const old = new Dexie("exhibition-visits");
  old.version(4).stores({
    visits: "id, exhibitionId", exhibitions: "id", works: "id", creators: "id", places: "key", artists: "id", thumbnails: "file",
  });
  await old.table("visits").add(visit("a", "Q1", "2020"));
  await old.table("works").add(work("Q10", ["Werk"], []));
  await old.table("exhibitions").add(exhibition("Q1", { workIds: ["Q10"] }));
  old.close();

  expect(await db.visits.toArray()).toEqual([visit("a", "Q1", "2020")]);
  expect(await db.works.get("Q10")).toEqual(work("Q10", ["Werk"], []));
  expect(await db.exhibitions.get("Q1")).toEqual(exhibition("Q1", { workIds: ["Q10"] }));

  const { venues, start, end, labels } = exhibition("Q1", {});
  await saveWork({
    id: "Q10", labels: { de: "Werk" }, creators: [], inception: { value: null, precision: "unknown" }, materials: [], depicts: [],
    collections: [], size: null, info: emptyInfo(), picture: null, pictureFailed: false,
    exhibitions: [{ id: "Q1", labels, venues, start, end }],
  });
  expect(await db.workDetails.get("Q10")).toMatchObject({ exhibitionIds: ["Q1"] });
  // The exhibition's list of works must survive.
  expect((await db.exhibitions.get("Q1"))!.workIds).toEqual(["Q10"]);
  await clearCache();
  expect(await db.workDetails.count()).toBe(0);
  expect(await db.visits.count()).toBe(1);
});
