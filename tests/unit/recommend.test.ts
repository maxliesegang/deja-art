import { describe, expect, it } from "vitest";
import { endsWithin, isCurrent } from "../../src/domain/exhibitions";
import { distanceTo, suggest } from "../../src/domain/recommend";
import type { CurrentExhibition, Qid } from "../../src/domain/types";
import { emptyInfo } from "../../src/wikidata/parse";
import { date, exhibition, sample } from "./fixtures";

const TODAY = "2026-12-30";
const running = (id: Qid, over: Partial<CurrentExhibition> = {}, end = "2027-02-01"): CurrentExhibition => {
  const { labels, venues } = exhibition(id);
  return {
    base: { id, labels, venues, start: date("2026-10-01"), end: date(end) },
    workIds: [], creatorIds: [], subjectIds: [], countries: [], positions: [], ...over,
  };
};
const known = () => {
  const library = sample();
  library.visits[0]!.venueId = "Q70";
  library.exhibitions.get("Q1")!.extra = {
    info: emptyInfo(), subjects: [{ id: "Q50", labels: { de: "Impressionismus" } }], curators: [], venues: {},
  };
  return library;
};

describe("suggest", () => {
  it("puts known people and works first, then subjects, then museums, then the rest", () => {
    const atMuseum = running("Q94");
    atMuseum.base.venues = [{ id: "Q70", labels: {} }];
    const result = suggest([
      running("Q95"), atMuseum, running("Q93", { subjectIds: ["Q50"] }), running("Q92", { workIds: ["Q11"] }),
      running("Q91", { creatorIds: ["Q21", "Q22"] }),
    ], known(), TODAY);
    expect(result.map(({ base, reason }) => [base.id, reason?.kind, reason?.items.map(({ id }) => id)])).toEqual([
      ["Q91", "known", ["Q21", "Q22"]], ["Q92", "known", ["Q11"]], ["Q93", "subject", ["Q50"]],
      ["Q94", "museum", ["Q70"]], ["Q95", undefined, undefined],
    ]);
  });

  it("recognises a known artist who is only recorded as the subject", () => {
    expect(suggest([running("Q91", { subjectIds: ["Q21"] })], known(), TODAY)[0]!.reason).toMatchObject({ kind: "known" });
  });

  it("does not take anonymous for an acquaintance", () => {
    expect(suggest([running("Q91", { creatorIds: ["Q4233718"] })], known(), TODAY)[0]!.reason).toBeNull();
  });

  it("leaves out what was visited or has ended since, and lists what ends first", () => {
    const list = [running("Q1"), running("Q91", {}, "2026-12-29"), running("Q92", {}, "2027-05-01"), running("Q93", {}, "2027-01-02")];
    expect(suggest(list, known(), TODAY).map(({ base }) => base.id)).toEqual(["Q93", "Q92"]);
  });
});

it("shows two entries for the same exhibition once, but not two exhibitions at one museum", () => {
  const at = (id: Qid, title: string, subjectIds: Qid[] = []) => {
    const item = running(id, { subjectIds });
    item.base.labels = { fr: title };
    item.base.venues = [{ id: "Q71", labels: {} }];
    return item;
  };
  const ids = (list: CurrentExhibition[], library = known()) => suggest(list, library, TODAY).map(({ base }) => base.id);
  expect(ids([at("Q91", "Un vestiaire à soi. XIXe siècle"), at("Q92", "Un vestiaire à soi. 19e siècle")])).toEqual(["Q91"]);
  expect(ids([at("Q91", "Eva, artiste", ["Q55"]), at("Q92", "A Free Spirit", ["Q55"])])).toEqual(["Q91"]);
  expect(ids([at("Q91", "Eva"), at("Q92", "Ida")])).toEqual(["Q91", "Q92"]);
  // Q1 was visited, so its twin is no recommendation either.
  expect(ids([at("Q91", "Eva"), at("Q1", "Eva")])).toEqual([]);
});

it("knows what ends soon, if the day is recorded", () => {
  expect(endsWithin({ start: date(null), end: date("2027-01-13") }, 14, TODAY)).toBe(true);
  expect(endsWithin({ start: date(null), end: date("2027-01-14") }, 14, TODAY)).toBe(false);
  expect(endsWithin({ start: date(null), end: date("2027-01") }, 14, TODAY)).toBe(false);
});

it("does not count permanent displays or an unknown end as running", () => {
  expect(isCurrent({ start: date("2019-09-04"), end: date("2090") }, TODAY)).toBe(false);
  expect(isCurrent({ start: date("2026-10-01"), end: date(null) }, TODAY)).toBe(false);
  expect(isCurrent({ start: date("2025-04-05"), end: date("2028-05-21") }, TODAY)).toBe(true);
});

it("measures the distance to the nearest venue", () => {
  const here = { lat: 49, lon: 8.4 };
  expect(distanceTo(running("Q91", { positions: [{ lat: 40, lon: 3 }, here] }), here)).toBe(0);
  expect(distanceTo(running("Q91"), here)).toBeNull();
});
