import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchCurrent, fetchDetails, fetchNearby, searchEverything } from "../../src/wikidata/api";
import { parseRetryAfter, resetRateLimit, sparql, type Row } from "../../src/wikidata/client";
import { parseExhibitions, parseInfo, parseLabels, parsePicturedWorks, parsePoint, parseWorkDetails, parseWorks } from "../../src/wikidata/parse";
import { exhibitionsQuery, labelsQuery, matching, nearbyVenuesQuery, sanitizeSearch } from "../../src/wikidata/queries";
import { entitySearch, fullText } from "../../src/wikidata/search";

const uri = (id: string) => ({ type: "uri" as const, value: `http://www.wikidata.org/entity/${id}` });
const uriOf = (value: string) => ({ type: "uri" as const, value });
const lit = (value: string, lang?: string) => ({ type: "literal" as const, value, ...(lang ? { "xml:lang": lang } : {}) });
const reply = (bindings: Row[], init?: ResponseInit) =>
  new Response(JSON.stringify({ head: { vars: [] }, results: { bindings } }), init);

/** What a request asks for: a SPARQL query, or the words sent to one of Wikidata's searches. */
const asked = (input: unknown, init?: RequestInit) => {
  const params = init?.body instanceof URLSearchParams ? init.body : new URL(String(input)).searchParams;
  return { query: params.get("query") ?? "", fullText: params.get("srsearch"), entity: params.get("search") };
};
const found = (ids: string[]) =>
  new Response(JSON.stringify({ query: { search: ids.map((title) => ({ title })) }, search: ids.map((id) => ({ id })) }));

describe("parsing", () => {
  it("merges rows of one work", () => {
    const { works, byExhibition } = parseWorks([
      { ex: uri("Q1"), work: uri("Q2"), creator: uri("Q3"), collection: uri("Q5") },
      { ex: uri("Q1"), work: uri("Q2"), creator: uri("Q4"), collection: uri("Q5") },
      { ex: uri("Q1"), work: uri("Q6"), creator: { type: "bnode", value: "t123" } },
    ]);
    expect(works.get("Q2")).toMatchObject({ creatorIds: ["Q3", "Q4"], collectionIds: ["Q5"] });
    expect(works.get("Q6")!.creatorIds).toEqual([]);
    expect(byExhibition.get("Q1")).toEqual(["Q2", "Q6"]);
  });

  it("always takes the same picture of several", () => {
    const image = (name: string) => uriOf(`http://commons.wikimedia.org/wiki/Special:FilePath/${name}.jpg`);
    const rows = [image("B"), image("A")].map((value) => ({ ex: uri("Q1"), work: uri("Q2"), image: value }));
    expect(parseWorks(rows).works.get("Q2")!.imageFile).toBe("A.jpg");
    expect(parseWorks(rows.reverse()).works.get("Q2")!.imageFile).toBe("A.jpg");
  });

  it("reads details from separate rows and takes the earliest of several dates", () => {
    const inception = (year: string) => ({ inception: lit(`${year}-01-01T00:00:00Z`), inceptionPrecision: lit("9") });
    const image = uriOf("http://commons.wikimedia.org/wiki/Special:FilePath/A.jpg");
    const rows = [{ image }, inception("1905"), inception("1903")].map((row) => ({ ex: uri("Q1"), work: uri("Q2"), ...row }));
    const expected = { inception: { value: "1903", precision: "year" } };
    expect(parseWorks(rows).works.get("Q2")).toMatchObject({ ...expected, imageFile: "A.jpg" });
    expect(parsePicturedWorks(rows.reverse())).toMatchObject([{ ...expected, file: "A.jpg" }]);
  });

  it("reads a work's details, and its size without the frame", () => {
    const row = (kind: string, value: Row[string]) => ({ kind: lit(kind), value });
    const rows = [
      row("creator", uri("Q3")), row("creator", uri("Q3")), row("material", uri("Q4")),
      row("height", lit("0.95")), row("height", lit("0.794")), row("width", lit("0.534")),
      { inception: lit("1914-01-01T00:00:00Z"), inceptionPrecision: lit("9") },
    ];
    expect(parseWorkDetails(rows)).toEqual({
      creatorIds: ["Q3"], materialIds: ["Q4"], depictsIds: [], collectionIds: [], file: null,
      size: { height: 79.4, width: 53.4 }, inception: { value: "1914", precision: "year" },
    });
    expect(parseWorkDetails(rows.slice(0, 4)).size).toBeNull();
  });

  it("merges venues and keeps the widest period", () => {
    const [ex] = parseExhibitions([
      { ex: uri("Q1"), venue: uri("Q7"), start: lit("2020-02-01T00:00:00Z"), startPrecision: lit("10") },
      { ex: uri("Q1"), venue: uri("Q8"), start: lit("2019-01-01T00:00:00Z"), startPrecision: lit("9") },
    ]);
    expect(ex).toMatchObject({ venueIds: ["Q7", "Q8"], start: { value: "2019", precision: "year" } });
  });

  it("prefers the recorded title and keeps every name for searching", () => {
    const names = parseLabels([
      { item: uri("Q1"), kind: lit("title"), text: lit("Titel", "de") },
      { item: uri("Q1"), kind: lit("label"), text: lit("Label", "de") },
      { item: uri("Q1"), kind: lit("alias"), text: lit("Alias", "fr") },
    ]).get("Q1")!;
    expect(names.labels).toEqual({ de: "Titel" });
    expect(names.all).toEqual(["Titel", "Label", "Alias"]);
  });

  it("collects links, descriptions and people, but no unsafe addresses", () => {
    const row = (kind: string, value: Row[string]) => ({ item: uri("Q1"), kind: lit(kind), value });
    const info = parseInfo([
      row("website", uriOf("http://haus.example/en/start")),
      row("website", uriOf("https://haus.example/")),
      row("describedAt", uriOf("javascript:alert(1)")),
      row("wikipedia", uriOf("https://fr.wikipedia.org/wiki/Test")),
      row("description", lit("Haus für Tests", "de")),
      row("curator", uri("Q5")),
      row("organizer", uri("Q6")),
    ]).get("Q1");
    expect(info).toEqual({
      descriptions: { de: "Haus für Tests" }, website: "https://haus.example/", describedAt: null,
      wikipedia: { fr: "https://fr.wikipedia.org/wiki/Test" }, subjectIds: [], curatorIds: ["Q5"], organizerIds: ["Q6"],
    });
  });

  it("reads points as longitude, latitude", () => {
    expect(parsePoint("Point(8.38 49.0)")).toEqual({ lon: 8.38, lat: 49 });
    expect(parsePoint("t1")).toBeNull();
  });
});

it("neutralises quotes and operators in user input", () => {
  expect(sanitizeSearch('Munch" . } DROP haswbstatement:P31')).toBe("munch drop haswbstatement p31");
});

it("uses standard SPARQL only, without extensions of the old query service", () => {
  const queries = [
    exhibitionsQuery(matching(["Q1"], ["Q2"])), labelsQuery(["Q1"]), nearbyVenuesQuery({ lat: 49, lon: 8.4 }, 15),
  ];
  for (const query of queries) expect(query).not.toMatch(/hint:|wikibase:(mwapi|around|box)|bd:/);
});

describe("client", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => { vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset(); resetRateLimit(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("uses GET for short and POST for long queries", async () => {
    fetchMock.mockImplementation(async () => reply([]));
    await sparql("ASK{}");
    await sparql(`#${"x".repeat(7000)}`);
    expect(fetchMock.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(["GET", "POST"]);
  });

  it("waits for a short Retry-After and tries once more", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "Retry-After": "5" } }))
      .mockResolvedValueOnce(reply([{ a: lit("1") }]));
    const result = sparql("ASK{}");
    await vi.advanceTimersByTimeAsync(4000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1500);
    expect(await result).toHaveLength(1);
  });

  it("reports a long Retry-After and sends nothing until then", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 429, headers: { "Retry-After": "120" } }));
    await expect(sparql("ASK{}")).rejects.toMatchObject({ kind: "rate-limited", retryAfterSeconds: 120 });
    await expect(sparql("ASK{}")).rejects.toMatchObject({ kind: "rate-limited" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not let a busy text search block the query service", async () => {
    fetchMock.mockImplementation(async (input) => String(input).includes("/w/api.php")
      ? new Response("", { status: 429, headers: { "Retry-After": "120" } }) : reply([]));
    await expect(entitySearch("test", "de")).rejects.toMatchObject({ kind: "rate-limited" });
    expect(await sparql("ASK{}")).toEqual([]);
  });

  it("treats search errors with status 200 as errors, and an empty search needs no query", async () => {
    fetchMock.mockImplementation(async () => new Response('{"error":{"code":"internal_api_error"}}'));
    await expect(fullText("test", ["Q5"], 10)).rejects.toMatchObject({ kind: "server" });
    fetchMock.mockReset().mockImplementation(async () => found([]));
    expect(await searchEverything("nichts", "de")).toMatchObject({ cities: [], museums: [], exhibitions: [], error: null });
    expect(fetchMock.mock.calls.every(([url]) => String(url).includes("/w/api.php"))).toBe(true);
  });

  it("treats a truncated answer with status 200 as an error", async () => {
    fetchMock.mockResolvedValue(new Response('{"results":{"bindings":[ java.util.concurrent.TimeoutException'));
    await expect(sparql("ASK{}")).rejects.toMatchObject({ kind: "server" });
  });

  it("keeps working after failures, with more requests than slots", async () => {
    fetchMock.mockImplementation(async () => { throw new TypeError("network"); });
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => sparql("ASK{}")));
    expect(results.every(({ status }) => status === "rejected")).toBe(true);
    fetchMock.mockImplementation(async () => reply([]));
    expect(await Promise.all(Array.from({ length: 5 }, () => sparql("ASK{}")))).toHaveLength(5);
  });

  it("reads Retry-After as seconds or date", () => {
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(parseRetryAfter("7", now)).toBe(7);
    expect(parseRetryAfter("Thu, 01 Jan 2026 00:00:30 GMT", now)).toBe(30);
    expect(parseRetryAfter(null, now)).toBe(60);
  });

  it("keeps the other results if one part of the search fails, and drops cities that only start alike", async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const { query, fullText, entity } = asked(input, init);
      if (fullText || entity) return found(["Q1", "Q2"]);
      if (query.includes("COUNT(DISTINCT ?ex)")) return new Response("", { status: 500 });
      if (query.includes("?cityDescription")) return reply([{ city: uri("Q1") }, { city: uri("Q2") }]);
      if (query.includes("skos:altLabel")) {
        return reply([
          { item: uri("Q1"), kind: lit("label"), text: lit("Richterswil", "de") },
          { item: uri("Q2"), kind: lit("label"), text: lit("Richter am See", "de") },
        ]);
      }
      return reply([]);
    });
    const results = await searchEverything("Richter", "de");
    expect(results.cities.map(({ id }) => id)).toEqual(["Q2"]);
    expect(results.error).toMatchObject({ kind: "server" });
    fetchMock.mockImplementation(async () => new Response("", { status: 500 }));
    await expect(searchEverything("Richter", "de")).rejects.toMatchObject({ kind: "server" });
  });

  it("allows typing errors and unrelated words only if nothing matches exactly", async () => {
    const museums = { Q1: "Louisiana Museum of Modern Art", Q2: "Museum am See", Q3: "Louisiana State Museum" };
    let exact = false;
    fetchMock.mockImplementation(async (input, init) => {
      const { query, fullText, entity } = asked(input, init);
      if (entity) return found(entity === "kobenhaven" ? ["Q4"] : []);
      if (fullText) return found(fullText.includes("P31=Q33506") && (exact || fullText.startsWith("lousiana~ ")) ? ["Q1", "Q2", "Q3"] : []);
      if (query.includes("COUNT(DISTINCT ?ex)")) {
        return reply(query.includes("wd:Q1 ")
          ? [{ venue: uri("Q2"), count: lit("9") }, { venue: uri("Q3"), count: lit("1") }, { venue: uri("Q1"), count: lit("5") }] : []);
      }
      if (query.includes("?cityDescription")) return reply(query.includes("wd:Q4 ") ? [{ city: uri("Q4") }] : []);
      if (query.includes("skos:altLabel")) {
        return reply(Object.entries({ ...museums, Q4: "København" }).filter(([id]) => query.includes(`wd:${id} `))
          .map(([id, name]) => ({ item: uri(id), kind: lit("label"), text: lit(name, "mul") })));
      }
      return reply([]);
    });
    const results = await searchEverything("lousiana museum in kobenhaven", "de");
    expect(results).toMatchObject({ similar: true, error: null });
    expect(results.museums.map(({ id }) => id)).toEqual(["Q1", "Q3"]);
    expect(results.cities.map(({ id }) => id)).toEqual(["Q4"]);

    exact = true;
    fetchMock.mockClear();
    expect((await searchEverything("louisiana", "de")).similar).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => asked(url).fullText?.includes("~"))).toBe(false);
  });

  it("follows redirects, reports deleted entries and unites creators", async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const { query } = asked(input, init);
      if (query.includes("owl:sameAs")) {
        return reply([{ ex: uri("Q1"), target: uri("Q2") }, { ex: uri("Q3") }]);
      }
      expect(query).not.toContain("wd:Q1 ");
      if (query.includes("P10661")) return reply([{ ex: uri("Q2"), creator: uri("Q30") }]);
      if (query.includes("P608")) return reply([{ ex: uri("Q2"), work: uri("Q20"), creator: uri("Q31") }]);
      if (query.includes("?venue")) return reply([{ ex: uri("Q2") }]);
      if (query.includes("skos:altLabel")) return reply([{ item: uri("Q20"), kind: lit("label"), text: lit("Werk", "de") }]);
      return reply([{ item: uri("Q2"), kind: lit("label"), text: lit("Tentoonstelling", "nl") }]);
    });
    const details = await fetchDetails(["Q1", "Q3"]);
    expect(details.redirects.get("Q1")).toBe("Q2");
    expect([...details.missing]).toEqual(["Q3"]);
    expect(details.exhibitions[0]).toMatchObject({
      id: "Q2", labels: { nl: "Tentoonstelling" }, workIds: ["Q20"], creatorIds: ["Q30", "Q31"],
    });
  });
});

describe("nearby", () => {
  const position = { lat: 49.0012, lon: 8.3835 };
  const nearbyReply = (recent: () => Response) => vi.fn(async (input: unknown, init?: RequestInit) => {
    const { query } = asked(input, init);
    if (query.includes("?until")) return recent();
    if (query.includes("geof:distance")) {
      return reply([
        { venue: uri("Q8"), location: lit("Point(8.45 49.0)"), count: lit("1") },
        { venue: uri("Q7"), location: lit("Point(8.4 49.0)"), count: lit("2") },
        { venue: uri("Q9"), location: lit("Point(8.7 49.0)"), count: lit("5") },
      ]);
    }
    return reply([]);
  });
  const row = (id: string, venue: string, end: string) => ({
    ex: uri(id), venue: uri(venue),
    start: lit("2026-01-01T00:00:00Z"), startPrecision: lit("11"), end: lit(`${end}T00:00:00Z`), endPrecision: lit("11"),
  });
  afterEach(() => vi.unstubAllGlobals());

  it("lists what is on now by distance", async () => {
    vi.stubGlobal("fetch", nearbyReply(() => reply([
      row("Q1", "Q8", "2026-12-31"), row("Q2", "Q7", "2026-12-31"),
      row("Q3", "Q7", "2026-02-01"), row("Q4", "Q9", "2026-12-31"),
    ])));
    const { running, venues } = await fetchNearby(position, 15, "2026-06-15");
    expect(running.map(({ id }) => id)).toEqual(["Q2", "Q1"]);
    expect(venues.map(({ id }) => id)).toEqual(["Q7", "Q8"]);
  });

  it("still lists museums if the exhibitions fail", async () => {
    vi.stubGlobal("fetch", nearbyReply(() => new Response("", { status: 503 })));
    const { running, venues } = await fetchNearby(position, 15, "2026-06-15");
    expect(running).toEqual([]);
    expect(venues).toHaveLength(2);
  });
});

it("collects running exhibitions with their connections and places", async () => {
  const row = (id: string, end: string) => ({
    ex: uri(id), venue: uri("Q7"),
    start: lit("2026-01-01T00:00:00Z"), startPrecision: lit("11"), end: lit(`${end}T00:00:00Z`), endPrecision: lit("11"),
  });
  vi.stubGlobal("fetch", vi.fn(async (input: unknown, init?: RequestInit) => {
    const { query } = asked(input, init);
    if (query.includes("?until")) return reply([row("Q1", "2026-12-31"), row("Q2", "2026-02-01")]);
    if (query.includes('"creator"')) {
      return reply([["creator", "Q3"], ["work", "Q4"], ["subject", "Q5"]].map(([kind, id]) =>
        ({ item: uri("Q1"), kind: lit(kind!), value: uri(id!) })));
    }
    if (query.includes("?country")) {
      return reply([{ item: uri("Q7"), country: uri("Q6") }, { item: uri("Q7"), location: lit("POINT(8.400000 49.000000)") }]);
    }
    if (query.includes('"movement"')) {
      return reply([["Q3", "person"], ["Q5", "person"], ["Q3", "movement", "Q8"]].map(([id, kind, value]) =>
        ({ item: uri(id!), kind: lit(kind!), ...(value ? { value: uri(value) } : {}) })));
    }
    if (query.includes("?shows")) return reply([{ item: uri("Q3"), other: uri("Q9"), shows: lit("2") }]);
    return reply([]);
  }));
  const current = await fetchCurrent("2026-06-15");
  vi.unstubAllGlobals();
  expect(current).toMatchObject([{
    base: { id: "Q1" }, creatorIds: ["Q3"], workIds: ["Q4"], subjectIds: ["Q5"], countries: [{ id: "Q6" }],
    positions: [{ lat: 49, lon: 8.4 }],
    artists: [{ id: "Q3", movementIds: ["Q8"] }, { id: "Q5", movementIds: [] }], movements: [{ id: "Q8" }],
    company: [{ artistId: "Q3", withId: "Q9", shows: 2 }],
  }]);
  expect(current).toHaveLength(1);
});
