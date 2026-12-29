import "fake-indexeddb/auto";
import Dexie from "dexie";
import { expect, it } from "vitest";
import { needsDetails } from "../../src/services/sync";
import { db } from "../../src/storage/db";
import { emptyInfo } from "../../src/wikidata/parse";
import { exhibition, visit, work } from "./fixtures";

it("keeps visits and works from version 2, and reloads details to get pictures", async () => {
  const old = new Dexie("exhibition-visits");
  old.version(2).stores({
    visits: "id, exhibitionId", exhibitions: "id", works: "id", creators: "id", places: "key",
  });
  const { imageFile: _, ...oldWork } = work("Q10", ["Werk"], []);
  await old.table("visits").add(visit("a", "Q1", "2020"));
  await old.table("works").add(oldWork);
  await old.table("exhibitions").add(exhibition("Q1", {
    workIds: ["Q10"], detailsFetchedAt: new Date().toISOString(),
    extra: { info: emptyInfo(), subjects: [], curators: [], venues: {} },
  }));
  old.close();

  expect(await db.visits.toArray()).toEqual([visit("a", "Q1", "2020")]);
  expect((await db.works.get("Q10"))!.imageFile).toBeNull();
  const migrated = await db.exhibitions.get("Q1");
  expect(migrated!.workIds).toEqual(["Q10"]);
  expect(needsDetails(migrated)).toBe(true);
});
