import "fake-indexeddb/auto";
import Dexie from "dexie";
import { expect, it } from "vitest";
import { needsDetails, isStale } from "../../src/services/sync";
import { db } from "../../src/storage/db";
import { exhibition, visit, work } from "./fixtures";

it("keeps everything from version 7, and reloads names to get the new languages", async () => {
  const now = new Date().toISOString();
  const old = new Dexie("exhibition-visits");
  old.version(7).stores({
    visits: "id, exhibitionId", exhibitions: "id", works: "id", creators: "id", places: "key", artists: "id",
    thumbnails: "file", workDetails: "id", current: "key",
  });
  const extra = { info: { descriptions: {}, website: null, describedAt: null, wikipedia: {} }, subjects: [], curators: [], venues: {} };
  await old.table("visits").add(visit("a", "Q1", "2020"));
  await old.table("exhibitions").add(exhibition("Q1", { workIds: ["Q10"], extra, detailsFetchedAt: now }));
  await old.table("works").add(work("Q10", ["Werk"], []));
  await old.table("places").add({ key: "city:Q2", kind: "city", id: "Q2", exhibitionIds: ["Q1"], openedAt: now, fetchedAt: now });
  await old.table("artists").add({ id: "Q3", fetchedAt: now });
  await old.table("workDetails").add({ id: "Q10", fetchedAt: now });
  await old.table("current").add({ key: "all", items: [], fetchedAt: now });
  old.close();

  expect(await db.visits.toArray()).toEqual([visit("a", "Q1", "2020")]);
  const kept = await db.exhibitions.get("Q1");
  expect(kept).toMatchObject({ workIds: ["Q10"], detailsFetchedAt: now });
  expect(needsDetails(kept)).toBe(true);
  expect(await db.works.count()).toBe(1);
  expect(await db.places.get("city:Q2")).toMatchObject({ exhibitionIds: ["Q1"], openedAt: now });
  for (const table of [db.places, db.artists, db.workDetails, db.current]) {
    expect(isStale((await table.toCollection().first())?.fetchedAt)).toBe(true);
  }
});
