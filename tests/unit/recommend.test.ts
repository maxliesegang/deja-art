import { describe, expect, it } from "vitest";
import { endsWithin, isCurrent } from "../../src/domain/exhibitions";
import { discover, distanceTo, filterSuggestions, groupByCountry } from "../../src/domain/recommend";
import type { Position } from "../../src/domain/geo";
import { withoutSubtitle } from "../../src/domain/text";
import type { CurrentExhibition, Qid } from "../../src/domain/types";
import { emptyInfo } from "../../src/wikidata/parse";
import { date, exhibition, library, sample } from "./fixtures";

const TODAY = "2026-12-30";
const running = (id: Qid, over: Partial<CurrentExhibition> = {}, end = "2027-02-01"): CurrentExhibition => {
  const { labels, venues } = exhibition(id);
  return {
    base: { id, labels, venues, start: date("2026-10-01"), end: date(end) },
    workIds: [], creatorIds: [], subjectIds: [], artists: [], movements: [], company: [], countries: [], positions: [], ...over,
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

const find = (list: CurrentExhibition[], of = known(), position: Position | null = null) => discover(list, of, TODAY, position);
const artist = (id: Qid, ...movementIds: Qid[]) => ({ id, labels: {}, movementIds });
const movement = { id: "Q60" as Qid, labels: { de: "Surrealismus" } };
const ids = (items: { base: { id: Qid } }[]) => items.map(({ base }) => base.id);
const best = (list: CurrentExhibition[], library = known()) => find(list, library).matches[0]?.reason;

describe("recommendations", () => {
  it("names what was seen, and on which visit", () => {
    // Q21 was seen twice; the newest visit has both of them.
    expect(best([running("Q91", { creatorIds: ["Q21", "Q22"] })]))
      .toMatchObject({ kind: "known", items: [{ id: "Q21" }, { id: "Q22" }], visit: { id: "v2" } });
    expect(best([running("Q91", { workIds: ["Q12"] })])).toMatchObject({ kind: "known", items: [{ id: "Q12" }], visit: { id: "v1" } });
    expect(best([running("Q91", { subjectIds: ["Q50"] })])).toMatchObject({ kind: "like", items: [{ id: "Q50" }], visit: { id: "v1" } });
  });

  it("recognises a known artist who is only recorded as the subject, but not anonymous", () => {
    expect(best([running("Q91", { subjectIds: ["Q21"] })])).toMatchObject({ kind: "known" });
    expect(best([running("Q91", { creatorIds: ["Q4233718"] })])).toBeUndefined();
  });

  it("prefers a solo exhibition to one name among many", () => {
    const crowd = Array.from({ length: 20 }, (_, i) => artist(`Q${300 + i}`));
    const result = find([
      running("Q91", { creatorIds: ["Q22"], artists: [artist("Q22"), ...crowd] }),
      running("Q92", { creatorIds: ["Q22"], artists: [artist("Q22")] }),
    ]);
    expect(ids(result.matches)).toEqual(["Q92", "Q91"]);
  });

  it("recommends a movement only if it shaped both the visit and the exhibition", () => {
    const library = known();
    library.creators.get("Q22")!.movementIds = ["Q60"];
    const solo = running("Q91", { artists: [artist("Q31", "Q60")], movements: [movement] });
    expect(best([solo], library)).toMatchObject({ kind: "like", items: [{ id: "Q60" }], visit: { id: "v2" } });
    const oneOfFive = [artist("Q31", "Q60"), artist("Q32"), artist("Q33"), artist("Q34"), artist("Q35")];
    expect(best([running("Q91", { artists: oneOfFive, movements: [movement] })], library)).toBeUndefined();
    library.exhibitions.get("Q2")!.creatorIds = ["Q21", "Q22", "Q23", "Q24", "Q25"];
    expect(best([solo], library)).toBeUndefined();
  });

  it("names someone shown together with a known artist", () => {
    const item = running("Q91", {
      creatorIds: ["Q31"], artists: [artist("Q31")],
      company: [{ artistId: "Q31", withId: "Q99", shows: 9 }, { artistId: "Q31", withId: "Q22", shows: 3 }],
    });
    expect(best([item])).toMatchObject({ kind: "company", artist: { id: "Q31" }, with: { id: "Q22" }, shows: 3 });
  });

  it("does not recommend something for a known museum or a broad subject, but notes the museum", () => {
    const library = known();
    library.exhibitions.get("Q1")!.extra!.subjects.push({ id: "Q186030", labels: {} });
    const item = running("Q94", { subjectIds: ["Q186030"] });
    item.base.venues = [{ id: "Q70", labels: {} }];
    const result = find([item], library);
    expect(result.matches).toEqual([]);
    expect(result.all[0]!.atKnownMuseum).toBe(true);
  });

  it("knows the museum of a visit that does not say where, if there is only one", () => {
    const library = known();
    library.exhibitions.get("Q3")!.venues = [{ id: "Q73", labels: {} }];
    const item = running("Q94");
    item.base.venues = [{ id: "Q73", labels: {} }];
    expect(find([item], library).all[0]!.atKnownMuseum).toBe(true);
  });

  it("leaves out what was visited or has ended since", () => {
    const of = { creatorIds: ["Q21"] as Qid[] };
    expect(ids(find([running("Q1", of), running("Q91", of, "2026-12-29"), running("Q93", of)]).matches)).toEqual(["Q93"]);
  });

  it("recommends what is still to come, but does not list it as running", () => {
    const item = running("Q91", { creatorIds: ["Q21"] });
    item.base.start = date("2027-01-15");
    const result = find([item], known(), { lat: 49, lon: 8.4 });
    expect(ids(result.matches)).toEqual(["Q91"]);
    expect([...result.all, ...result.nearby]).toEqual([]);
  });
});

it("puts what was pushed back last without reordering the rest, and the longest there first", () => {
  const list = (["Q91", "Q92", "Q93", "Q94"] as Qid[]).map((id) => running(id, { creatorIds: ["Q22"] }));
  const matches = (...pushedBack: Qid[]) => ids(discover(list, known(), TODAY, null, pushedBack).matches);
  expect(matches()).toEqual(["Q91", "Q92", "Q93", "Q94"]);
  expect(matches("Q92", "Q91")).toEqual(["Q93", "Q94", "Q92", "Q91"]);
  expect(matches("Q94", "Q93", "Q92", "Q91")).toEqual(["Q94", "Q93", "Q92", "Q91"]);
});

it("varies the reasons, and lets what opens much later wait", () => {
  const of = (id: Qid) => ({ creatorIds: [id], artists: [artist(id)] });
  const later = running("Q94", of("Q22"), "2028-02-01");
  later.base.start = date("2027-10-01");
  const list = [later, running("Q91", of("Q22")), running("Q92", of("Q22")), running("Q93", of("Q23"))];
  const library = known();
  // Both artists are then known from the same visit only, so they weigh the same.
  library.exhibitions.get("Q3")!.creatorIds = [];
  expect(ids(find(list, library).matches)).toEqual(["Q91", "Q93", "Q92", "Q94"]);
});

describe("with a position", () => {
  const here = { lat: 49, lon: 8.4 };
  const paris = { lat: 48.86, lon: 2.35 };
  const near = { positions: [{ lat: 49.1, lon: 8.4 }] };

  it("puts the nearer of two equals first, but keeps something outstanding far away", () => {
    const of = { creatorIds: ["Q22"] as Qid[] };
    const list = [running("Q91", { ...of, positions: [paris] }), running("Q92", { ...of, ...near }, "2027-05-01")];
    expect(ids(find(list, known(), here).matches)).toEqual(["Q92", "Q91"]);
    expect(ids(find(list).matches)).toEqual(["Q91", "Q92"]);
  });

  it("drops weak matches far away", () => {
    const weak = { artists: [artist("Q31")], company: [{ artistId: "Q31" as Qid, withId: "Q22" as Qid, shows: 2 }] };
    expect(ids(find([running("Q91", { ...weak, positions: [{ lat: 40, lon: -74 }] }), running("Q92", { ...weak, ...near })], known(), here).matches))
      .toEqual(["Q92"]);
  });

  it("offers one thing nearby that has nothing to do with the visits, rather at a new museum", () => {
    const atKnown = running("Q91", { positions: [here] });
    atKnown.base.venues = [{ id: "Q70", labels: {} }];
    const list = [atKnown, running("Q92", near), running("Q93", { positions: [paris] }), running("Q94", { ...near, creatorIds: ["Q21"] })];
    const result = find(list, known(), here);
    expect(ids(result.nearby)).toEqual(["Q91", "Q92", "Q94"]);
    expect(result.fresh?.base.id).toBe("Q92");
    expect(result.moreFresh).toBe(true);
    expect(discover(list, known(), TODAY, here, ["Q92"]).fresh?.base.id).toBe("Q91");
    expect(find(list).fresh).toBeNull();
    expect(find(list, library([], [], [], []), here).fresh).toBeNull();
  });
});

it("shows two entries for the same exhibition once, but not two exhibitions at one museum", () => {
  const at = (id: Qid, title: string, subjectIds: Qid[] = []) => {
    const item = running(id, { subjectIds });
    item.base.labels = { fr: title };
    item.base.venues = [{ id: "Q71", labels: {} }];
    return item;
  };
  const twins = (list: CurrentExhibition[]) => ids(find(list).all);
  expect(twins([at("Q91", "Un vestiaire à soi. XIXe siècle"), at("Q92", "Un vestiaire à soi. 19e siècle")])).toEqual(["Q91"]);
  expect(twins([at("Q91", "Eva, artiste", ["Q55"]), at("Q92", "A Free Spirit", ["Q55"])])).toEqual(["Q91"]);
  expect(twins([at("Q91", "Eva"), at("Q92", "Ida")])).toEqual(["Q91", "Q92"]);
  // Q1 was visited, so its twin is no recommendation either.
  expect(twins([at("Q91", "Eva"), at("Q1", "Eva")])).toEqual(["Q1"]);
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

describe("the complete list", () => {
  const france = { id: "Q142" as Qid, labels: { de: "Frankreich", en: "France" } };
  const spain = { id: "Q29" as Qid, labels: { de: "Spanien" } };
  const list = () => find([
    running("Q91", { countries: [spain, france] }, "2027-05-01"), running("Q92", { countries: [france] }), running("Q93"),
    running("Q1", {}, "2027-01-05"),
  ]).all;

  it("also has what was visited, without a reason, and starts with what ends first", () => {
    expect(ids(list())).toEqual(["Q1", "Q92", "Q93", "Q91"]);
    expect(list()[0]!.reason).toBeNull();
  });

  it("can be filtered by country in any language", () => {
    expect(ids(filterSuggestions(list(), "france"))).toEqual(["Q92", "Q91"]);
    expect(ids(filterSuggestions(list(), "FRANKREICH spanien"))).toEqual(["Q91"]);
    expect(filterSuggestions(list(), " ")).toHaveLength(4);
  });

  it("can be grouped by country, with unknown ones last", () => {
    const groups = groupByCountry(list(), (a, b) => a.labels.de!.localeCompare(b.labels.de!));
    expect(groups.map(({ country, items }) => [country?.id, ids(items)])).toEqual([
      ["Q142", ["Q92", "Q91"]], ["Q29", ["Q91"]], [undefined, ["Q1", "Q93"]],
    ]);
  });
});

it("shortens a title to what it is known by", () => {
  expect(withoutSubtitle("Fantastische Frauen. Surreale Welten")).toBe("Fantastische Frauen");
  expect(withoutSubtitle("Hans Thoma – ein Maler als Museumsdirektor")).toBe("Hans Thoma");
  expect(withoutSubtitle("18. Jahrhundert in Farbe")).toBe("18. Jahrhundert in Farbe");
  expect(withoutSubtitle("Le Cubisme")).toBe("Le Cubisme");
});
