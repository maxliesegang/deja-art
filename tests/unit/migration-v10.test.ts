import "fake-indexeddb/auto";
import Dexie from "dexie";
import { expect, it } from "vitest";
import { needsArtist } from "../../src/services/sync";
import { db } from "../../src/storage/db";
import { exhibition, visit } from "./fixtures";

it("keeps everything from version 9, and loads the artists' works without pictures", async () => {
  const now = new Date().toISOString();
  const old = new Dexie("exhibition-visits");
  old.version(9).stores({
    visits: "id, exhibitionId", exhibitions: "id", works: "id", creators: "id", places: "key", artists: "id",
    thumbnails: "file", workDetails: "id", current: "key",
  });
  await old.table("visits").add(visit("a", "Q1", "2020"));
  await old.table("exhibitions").add(exhibition("Q1", { detailsFetchedAt: now }));
  await old.table("artists").add({ id: "Q20", labels: { de: "Name" }, works: [], workCount: 3, picturesFailed: false, exhibitionIds: [], fetchedAt: now });
  old.close();

  expect(await db.visits.toArray()).toEqual([visit("a", "Q1", "2020")]);
  expect(await db.exhibitions.get("Q1")).toMatchObject({ detailsFetchedAt: now });
  const artist = await db.artists.get("Q20");
  // Usable offline until then.
  expect(artist).toMatchObject({ labels: { de: "Name" }, workCount: 3 });
  expect(needsArtist(artist)).toBe(true);
});
