import { expect, it } from "vitest";
import { findEncounters } from "../../src/domain/search";
import { parsePictures } from "../../src/wikidata/commons";
import { fileNameOf } from "../../src/wikidata/parse";
import { sample } from "./fixtures";

const info = (over: object = {}, meta: Record<string, string> = {}) => [{
  thumburl: "https://upload.wikimedia.org/a.jpg", thumbwidth: 500, thumbheight: 300,
  descriptionurl: "https://commons.wikimedia.org/wiki/File:A.jpg",
  extmetadata: Object.fromEntries(
    Object.entries({ LicenseShortName: "CC BY 4.0", Artist: "Jemand", ...meta }).map(([key, value]) => [key, { value }]),
  ),
  ...over,
}];
const parse = (imageinfo: ReturnType<typeof info>) =>
  parsePictures({ query: { pages: [{ title: "File:A.jpg", imageinfo }] } }, ["A.jpg"], (html) => html).get("A.jpg");

it("follows renamed files back to the name that was asked for", () => {
  const found = parsePictures({
    query: {
      normalized: [{ from: "File:alt.jpg", to: "File:Alt.jpg" }],
      redirects: [{ from: "File:Alt.jpg", to: "File:Neu.jpg" }],
      pages: [{ title: "File:Neu.jpg", imageinfo: info() }],
    },
  }, ["alt.jpg", "fehlt.jpg"], (html) => html);
  expect([...found.keys()]).toEqual(["alt.jpg"]);
});

it("only accepts free files from Wikimedia, and safe links", () => {
  expect(parse(info())).toMatchObject({ license: "CC BY 4.0", author: "Jemand", licenseUrl: null });
  expect(parse(info({}, { LicenseShortName: "" }))).toBeUndefined();
  expect(parse(info({}, { NonFree: "true" }))).toBeUndefined();
  expect(parse(info({ thumburl: "https://evil.example/a.jpg" }))).toBeUndefined();
  expect(parse(info({}, { LicenseUrl: "javascript:alert(1)" }))?.licenseUrl).toBeNull();
  expect(parse(info({}, { Attribution: "So nennen" }))?.author).toBe("So nennen");
});

it("reads file names", () => {
  expect(fileNameOf("http://commons.wikimedia.org/wiki/Special:FilePath/Caf%C3%A9_1.jpg")).toBe("Café 1.jpg");
  expect(fileNameOf("http://commons.wikimedia.org/wiki/Special:FilePath/100%.jpg")).toBeNull();
  expect(fileNameOf("t123")).toBeNull();
});

it("finds encounters with an artist, but none with anonymous or unseen ones", () => {
  expect(findEncounters("Q21", sample())?.works.map(({ work }) => work.id).sort()).toEqual(["Q11", "Q12"]);
  expect(findEncounters("Q23", sample())?.visitsWithoutWorks).toHaveLength(2);
  expect(findEncounters("Q4233718", sample())).toBeNull();
  expect(findEncounters("Q999", sample())).toBeNull();
});
