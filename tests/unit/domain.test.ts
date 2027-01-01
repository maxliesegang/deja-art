import { describe, expect, it } from "vitest";
import { createBackup, parseBackup } from "../../src/domain/backup";
import { usefulDescription } from "../../src/domain/description";
import {
  certainDate, filterExhibitions, groupByPhase, mayBeOpen, mayHaveOpened, organizersToShow, rankMatches, visitWindow, yearOfMonth,
} from "../../src/domain/exhibitions";
import { compareNewestFirst, formatFuzzyDate, formatMonths, fromWikidataTime, isValidFuzzyDate } from "../../src/domain/fuzzyDate";
import { COARSENING_ERROR_KM, coarsen, distanceKm } from "../../src/domain/geo";
import { pickLabel } from "../../src/domain/labels";
import { findOverlap } from "../../src/domain/overlap";
import { search } from "../../src/domain/search";
import { currentVisit, groupByVisits, sortVisits } from "../../src/domain/sightings";
import { normalize } from "../../src/domain/text";
import type { Qid } from "../../src/domain/types";
import { creator, date, exhibition, sample, visit } from "./fixtures";

const ids = (items: { id: string }[]) => items.map(({ id }) => id);

describe("organisers of an exhibition", () => {
  const shown = (venues: Qid[], organizers?: Qid[]) => {
    const named = (list: Qid[]) => list.map((id) => ({ id, labels: {} }));
    const info = { descriptions: {}, website: null, describedAt: null, wikipedia: {} };
    return ids(organizersToShow({
      venues: named(venues),
      extra: { info, subjects: [], curators: [], venues: {}, ...(organizers && { organizers: named(organizers) }) },
    }));
  };
  it("are left out if the venue organised it alone or none is recorded", () => {
    expect(shown(["Q1"], ["Q1"])).toEqual([]);
    expect(shown(["Q1", "Q2"], ["Q2", "Q1"])).toEqual([]);
    expect(shown(["Q1"])).toEqual([]);
  });
  it("are all named in a cooperation, the venue first", () => {
    expect(shown(["Q1"], ["Q2", "Q1", "Q3"])).toEqual(["Q1", "Q2", "Q3"]);
  });
  it("do not include a venue that only hosts", () => {
    expect(shown(["Q1"], ["Q2", "Q3"])).toEqual(["Q2", "Q3"]);
  });
});

describe("a visit without a date", () => {
  const between = (start: string | null, end: string | null) =>
    visitWindow({ start: date(start), end: date(end) }, "2026-06-15");
  it("is narrowed down to the exhibition's period, never into the future", () => {
    expect(between("2020-02-13", "2020-07-15")).toEqual({ start: date("2020-02-13"), end: date("2020-07-15") });
    expect(between("2025-04-05", "2028-05-21")).toEqual({ start: date("2025-04-05"), end: date(null) });
    expect(between(null, "2020")).toEqual({ start: date(null), end: date("2020") });
    expect(between(null, "2028")).toBeNull();
    expect(between(null, null)).toBeNull();
  });
  it("is sorted by that period, and last if there is none", () => {
    const exhibitions = new Map([
      exhibition("Q1", { start: date("2020-02-13"), end: date("2020-07-15") }),
      exhibition("Q2", { start: date("2025-04-05"), end: date("2028-05-21") }),
    ].map((item) => [item.id, item]));
    const visits = [visit("none", "Q9", null), visit("2019", "Q9", "2019"), visit("ran 2020", "Q1", null),
      visit("2024", "Q9", "2024"), visit("since 2025", "Q2", null), visit("2026", "Q9", "2026-01-02")];
    expect(ids(sortVisits(visits, exhibitions, "2026-06-15")))
      .toEqual(["2026", "since 2025", "2024", "ran 2020", "2019", "none"]);
  });
  it.each([
    ["2020-02-13", "2020-07-15", "Feb.–Juli 2020"], ["2020-02-01", "2020-02-20", "Feb. 2020"],
    ["2017", "2018-03", "2017–2018"], ["2025-04-05", null, "Apr. 2025"], [null, "2020", "2020"],
  ])("%s to %s", (start, end, text) => expect(formatMonths(date(start), date(end), "de")).toBe(text));
});

describe("normalize", () => {
  it.each([
    ["Cézanne, Paul", "cezanne paul"], ["Straße", "strasse"], ["Ødegård", "odegard"], ["  L’Œuvre! ", "l oeuvre"],
  ])("%s", (input, expected) => expect(normalize(input)).toBe(expected));
});

describe("search", () => {
  it("finds a work by title in any language, with all visits newest first", () => {
    for (const query of ["apfelkorb", "PANIER DE POMMES", "basket of apples"]) {
      const { works } = search(query, sample());
      expect(ids(works.map((hit) => hit.work))).toEqual(["Q11"]);
      expect(ids(works[0]!.visits)).toEqual(["v2", "v1"]);
    }
  });

  it("finds a creator without accents and lists the recorded works", () => {
    const result = search("cezanne", sample());
    expect(result.works).toEqual([]);
    expect(result.creators).toHaveLength(1);
    expect(ids(result.creators[0]!.works.map((hit) => hit.work)).sort()).toEqual(["Q11", "Q12"]);
    expect(result.creators[0]!.visitsWithoutWorks).toEqual([]);
  });

  it("lists a work once if its title and its artist both match, with matching titles first", () => {
    const lib = sample();
    lib.works.get("Q12")!.searchTitles.push("Bathers by Paul Cézanne");
    lib.works.get("Q13")!.searchTitles.push("Hommage à Cézanne");
    const result = search("cezanne", lib);
    expect(ids(result.works.map((hit) => hit.work))).toEqual(["Q13"]);
    expect(ids(result.creators[0]!.works.map((hit) => hit.work))).toEqual(["Q12", "Q11"]);
  });

  it("keeps a title in view if the name only matches by chance", () => {
    const lib = sample();
    lib.creators.get("Q21")!.searchNames.push("Abadi");
    const result = search("bad", lib);
    expect(ids(result.works.map((hit) => hit.work))).toEqual(["Q12"]);
  });

  it("finds creators by alias", () => {
    expect(search("milla", sample()).creators[0]!.creator.id).toBe("Q22");
  });

  it("finds a creator who was represented without recorded works", () => {
    const [hit] = search("ohnewerk", sample()).creators;
    expect(hit!.works).toEqual([]);
    expect(ids(hit!.visitsWithoutWorks)).toEqual(["v2", "v3"]);
  });

  it("finds nothing", () => {
    expect(search("rembrandt", sample())).toEqual({ works: [], creators: [], partial: false });
  });

  it("combines name and title", () => {
    expect(ids(search("cezanne badende", sample()).works.map((hit) => hit.work))).toEqual(["Q12"]);
  });

  it("falls back to the creator if the title is unknown", () => {
    const result = search("Cézanne Kartenspieler", sample());
    expect(result.partial).toBe(true);
    expect(result.creators[0]!.creator.id).toBe("Q21");
  });

  it("ignores queries that are too short", () => {
    expect(search("c", sample()).creators).toEqual([]);
  });

  it("does not treat 'anonymous' as one creator", () => {
    expect(search("anonym", sample()).creators).toEqual([]);
  });
});

it("groups what was seen on the same visits, in the given order", () => {
  const [a, b] = [visit("v1", "Q1", "2024-03"), visit("v2", "Q2", "2026-03-14")];
  const groups = groupByVisits([{ id: "x", visits: [a, b] }, { id: "y", visits: [b] }, { id: "z", visits: [a, b] }]);
  expect(groups.map(({ visits, items }) => [ids(visits), ids(items)])).toEqual([[["v1", "v2"], ["x", "z"]], [["v2"], ["y"]]]);
});

describe("findOverlap", () => {
  it("reports shared works and creators, but not the exhibition's own visits", () => {
    const lib = sample();
    lib.visits.push(visit("again", "Q1", "2025-01-01"));
    const overlap = findOverlap(lib.exhibitions.get("Q1")!, lib);
    expect(overlap.works.map(({ work, visits }) => [work.id, ids(visits)])).toEqual([["Q11", ["v2"]]]);
    expect(overlap.creators.map(({ creator: c, visits }) => [c.id, ids(visits)])).toEqual([["Q21", ["v2"]]]);
  });

  it("is empty if only this exhibition was visited", () => {
    const lib = sample();
    lib.visits = [visit("v1", "Q1", "2024")];
    expect(findOverlap(lib.exhibitions.get("Q1")!, lib)).toEqual({ works: [], creators: [] });
  });

  it("ignores anonymous works' creator", () => {
    const lib = sample();
    lib.creators.set("Q4233718", creator("Q4233718", "Anonym"));
    expect(findOverlap(exhibition("Q9", { creatorIds: ["Q4233718"] }), lib).creators).toEqual([]);
  });
});

describe("dates", () => {
  it.each([
    [11, { value: "1890-01-01", precision: "day" }],
    [10, { value: "1890-01", precision: "month" }],
    [9, { value: "1890", precision: "year" }],
    [8, { value: "1890", precision: "decade" }],
    [7, { value: "1801", precision: "century" }],
    [6, { value: null, precision: "unknown" }],
  ])("keeps Wikidata precision %i", (precision, expected) => {
    expect(fromWikidataTime("1890-01-01T00:00:00Z", precision)).toEqual(expected);
  });

  it("puts 1900 in the 19th century and leaves BCE unknown", () => {
    expect(fromWikidataTime("1900-01-01T00:00:00Z", 7).value).toBe("1801");
    expect(fromWikidataTime("-0500-01-01T00:00:00Z", 9).value).toBeNull();
  });

  it("never shows an invented day", () => {
    expect(formatFuzzyDate(date("2026-03"), "de")).toBe("März 2026");
    expect(formatFuzzyDate(date("2026"), "de")).toBe("2026");
    expect(formatFuzzyDate(date("2026-03-14"), "fr")).toBe("14 mars 2026");
  });

  it("validates", () => {
    expect(isValidFuzzyDate(date("2024-02-29"))).toBe(true);
    expect(isValidFuzzyDate(date("2023-02-29"))).toBe(false);
    expect(isValidFuzzyDate({ value: "2023", precision: "day" })).toBe(false);
    expect(isValidFuzzyDate({ value: "2023-13", precision: "month" })).toBe(false);
  });

  it("sorts unknown dates last", () => {
    expect([null, "2024", "2026-01-05"].map(date).sort(compareNewestFirst).map((d) => d.value))
      .toEqual(["2026-01-05", "2024", null]);
  });
});

describe("exhibition list", () => {
  const list = [
    exhibition("Q1", { start: date("2020-01-01"), end: date("2020-05-01") }),
    exhibition("Q2", { start: date("2026-01-01"), end: date("2026-12-31") }),
    exhibition("Q3", { start: date("2023"), end: date("2024") }),
    exhibition("Q4", { start: date("2027-01-01"), end: date("2027-02-01") }),
    exhibition("Q5"),
    exhibition("Q6", { start: date("2019-01-01"), labels: { de: "Tizian" }, venues: [{ id: "Q9", labels: { de: "Städel" } }] }),
  ];
  it("shows running first, then upcoming, past by date, undated", () => {
    expect(groupByPhase(list, "2026-06-01").map(({ phase, items }) => [phase, ids(items)])).toEqual([
      ["running", ["Q2"]], ["upcoming", ["Q4"]], ["past", ["Q3", "Q1", "Q6"]], ["undated", ["Q5"]],
    ]);
  });
  it("filters by title and museum without accents", () => {
    expect(ids(filterExhibitions(list, "stadel tiz"))).toEqual(["Q6"]);
  });
});

describe("labels", () => {
  it("prefers the language, then the default for all, then anything", () => {
    expect(pickLabel({ en: "a", mul: "b", it: "c" }, "it")).toBe("c");
    expect(pickLabel({ en: "a", mul: "b" }, "it")).toBe("b");
    expect(pickLabel({ nl: "d" }, "de")).toBe("d");
    expect(pickLabel({}, "de")).toBeNull();
  });
});

describe("geo", () => {
  it("coarsens within the assumed error", () => {
    const zkm = { lat: 49.0011, lon: 8.3835 };
    expect(coarsen(zkm)).toEqual({ lat: 49, lon: 8.4 });
    for (const lat of [0.05, 0.149, 49.05, 60.0499]) {
      const position = { lat, lon: 8.0499 };
      expect(distanceKm(position, coarsen(position))).toBeLessThan(COARSENING_ERROR_KM);
    }
  });
});

describe("backup", () => {
  const visits = [visit("a", "Q1", "2026-03"), visit("b", "Q2", null)];
  const file = () => JSON.parse(JSON.stringify(createBackup(visits, "2026-01-01T00:00:00.000Z")));
  it("round-trips", () => expect(parseBackup(JSON.stringify(file()))).toEqual({ ok: true, visits }));
  it("rejects other files, newer versions and broken visits", () => {
    expect(parseBackup("nope")).toEqual({ ok: false, reason: "not-a-backup" });
    expect(parseBackup("[]")).toEqual({ ok: false, reason: "not-a-backup" });
    expect(parseBackup(JSON.stringify({ ...file(), version: 2 }))).toEqual({ ok: false, reason: "newer-version" });
    const broken = file();
    broken.visits[1].exhibitionId = "javascript:alert(1)";
    expect(parseBackup(JSON.stringify(broken))).toEqual({ ok: false, reason: "invalid-visit" });
  });
  it("drops unknown fields", () => {
    const extra = file();
    extra.visits[0].evil = true;
    expect(parseBackup(JSON.stringify(extra))).toEqual({ ok: true, visits });
  });
});

it("shows a description only if it says something new", () => {
  const zkm = "ZKM | Zentrum für Kunst und Medien Karlsruhe";
  for (const text of [
    undefined, "Kunstausstellung", "exhibition", "exposition d'art", "Ausstellung im Städel 2013/14",
    "Kunstausstellung im ZKM in Karlsruhe", "Kunstausstellung im Zentrum für Kunst und Medien, Karlsruhe",
  ]) expect(usefulDescription(text, ["Titel", zkm]), text).toBeNull();
  const text = "Ausstellung aus dem Jahr 2008, die sich dem Mythos des Marsyas widmete";
  expect(usefulDescription(text, ["Titel", zkm])).toBe(text);
});

it("lists hits in the title before merely related ones, running first", () => {
  const list = [
    exhibition("Q1", { labels: { de: "Etwas anderes" }, start: date("2024") }),
    exhibition("Q2", { labels: { de: "Monet früh" }, start: date("2001") }),
    exhibition("Q3", { labels: { fr: "Monet" }, start: date("2020") }),
    exhibition("Q4", { labels: { de: "Monet bald" }, start: date("2027-03-01"), end: date("2027-05-01") }),
    exhibition("Q5", { labels: { de: "Monet jetzt" }, start: date("2026-05-01"), end: date("2026-07-01") }),
  ];
  const { direct, other } = rankMatches(list, "monet", "2026-06-15");
  expect(direct.map(({ id }) => id)).toEqual(["Q5", "Q4", "Q3", "Q2"]);
  expect(other.map(({ id }) => id)).toEqual(["Q1"]);
});

describe("being there now", () => {
  const today = "2026-06-15";
  it.each([
    ["running", "2026-05-01", "2026-07-01", true],
    ["last day", "2026-05-01", today, true],
    ["over", "2026-05-01", "2026-06-14", false],
    ["not open yet", "2026-06-16", null, false],
    ["opened lately, no end recorded", "2026-03", null, true],
    ["opened long ago, no end recorded", "2019-03", null, false],
    ["no dates", null, null, false],
  ])("%s", (_, start, end, expected) =>
    expect(mayBeOpen(exhibition("Q1", { start: date(start), end: date(end) }), today)).toBe(expected));

  it("takes the latest check-in of today, not a vague or older date", () => {
    const later = { ...visit("b", "Q2", today), createdAt: "2026-06-15T12:00:00.000Z" };
    const visits = [visit("a", "Q1", today), later, visit("c", "Q3", "2026-06"), visit("d", "Q4", "2026-06-14")];
    expect(currentVisit(visits, today)?.id).toBe("b");
    expect(currentVisit(visits, "2026-06-16")).toBeNull();
  });
});

describe("dates of earlier visits", () => {
  const today = "2026-06-15";
  const run = (start: string | null, end: string | null) => ({ start: date(start), end: date(end) });

  it("claims only what the exhibition's dates prove", () => {
    const certain = (start: string | null, end: string | null) => certainDate(run(start, end), today).value;
    expect(certain("2019-02-01", "2019-06-30")).toBe("2019");
    expect(certain("2019", "2019")).toBe("2019");
    expect(certain("2019-02-03", "2019-02-20")).toBe("2019-02");
    expect(certain("2019-02-03", "2019-02-03")).toBe("2019-02-03");
    expect(certain("2018-09-20", "2019-03-10")).toBeNull();
    // Still running: until today.
    expect(certain("2026-02-01", "2027-01-10")).toBe("2026");
    expect(certain("2025-11-01", "2026-12-01")).toBeNull();
    expect(certain("2026-06-15", "2026-09-01")).toBe("2026-06");
    expect(certain("2026-07-01", "2026-09-01")).toBeNull();
    expect(certain(null, "2019-06-30")).toBeNull();
  });

  it("knows the year of a month if there is only one", () => {
    const winter = run("2018-09-20", "2019-03-10");
    expect(["09", "12", "01", "03", "06"].map((month) => yearOfMonth(winter, month))).toEqual(["2018", "2018", "2019", "2019", null]);
    expect(yearOfMonth(run("2018-03-01", "2019-04-30"), "03")).toBeNull();
    expect(yearOfMonth(run("2016-09-20", "2019-03-10"), "10")).toBeNull();
    expect(yearOfMonth(run("2018-09-20", null), "10")).toBeNull();
  });

  it("allows visits from the first day on", () => {
    expect([run("2026-06-15", null), run("2026-06-16", null), run("2026", null), run(null, null), run("2027", "2027")]
      .map((period) => mayHaveOpened(period, today))).toEqual([true, false, true, true, false]);
  });
});
