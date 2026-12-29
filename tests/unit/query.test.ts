import { describe, expect, it } from "vitest";
import { editDistance, similarity, splitQuery } from "../../src/domain/query";

describe("splitting a search", () => {
  it("separates name, kind of place and city", () => {
    expect(splitQuery("lousiana museum in kobenhaven")).toEqual({
      words: ["lousiana", "museum", "kobenhaven"], distinctive: ["lousiana", "kobenhaven"],
      subject: ["lousiana"], place: "kobenhaven",
    });
    expect(splitQuery("museum in new york")).toMatchObject({ subject: ["new", "york"], place: "new york" });
  });

  it("keeps words that are all there is", () => {
    expect(splitQuery("museum")).toMatchObject({ distinctive: ["museum"], place: null });
    expect(splitQuery("in")).toMatchObject({ words: ["in"], place: null });
  });
});

it("counts typing errors", () => {
  expect(editDistance("lousiana", "louisiana")).toBe(1);
  expect(editDistance("guggenhiem", "guggenheim")).toBe(1);
  expect(editDistance("", "abc")).toBe(3);
});

it("compares words with names, regardless of accents, and strictly for short words", () => {
  expect(similarity(["kobenhaven"], ["Kopenhagen", "København"])).toEqual({ matched: 1, errors: 1 });
  expect(similarity(["mak"], ["MAN"])).toEqual({ matched: 0, errors: 0 });
  expect(similarity(["richter"], ["Richterswil"]).matched).toBe(0);
});
