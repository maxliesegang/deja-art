import "fake-indexeddb/auto";
import Dexie from "dexie";
import { expect, it } from "vitest";
import { clearCache, db, saveCurrent } from "../../src/storage/db";
import { exhibition, visit } from "./fixtures";

it("keeps everything from version 5 and can then store running exhibitions, which count as cache", async () => {
  const old = new Dexie("exhibition-visits");
  old.version(5).stores({
    visits: "id, exhibitionId", exhibitions: "id", works: "id", creators: "id", places: "key", artists: "id",
    thumbnails: "file", workDetails: "id",
  });
  await old.table("visits").add(visit("a", "Q1", "2020"));
  await old.table("exhibitions").add(exhibition("Q1", { workIds: ["Q10"] }));
  old.close();

  expect(await db.visits.toArray()).toEqual([visit("a", "Q1", "2020")]);
  expect(await db.exhibitions.get("Q1")).toEqual(exhibition("Q1", { workIds: ["Q10"] }));

  await saveCurrent([]);
  expect(await db.current.get("all")).toMatchObject({ items: [] });
  await clearCache();
  expect(await db.current.count()).toBe(0);
  expect(await db.visits.count()).toBe(1);
});
