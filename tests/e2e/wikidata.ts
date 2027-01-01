import type { BrowserContext } from "@playwright/test";

// Invented sample data, for tests only.
interface Entry { labels: Record<string, string>; aliases?: string[] }
const names: Record<string, Entry> = {
  Q100: { labels: { de: "Farbe im Test", en: "Colour under Test" } },
  Q101: { labels: { nl: "Licht en Test" } },
  Q102: { labels: { de: "Leere Ausstellung" } },
  Q103: { labels: { de: "Wanderschau" } },
  Q104: { labels: { de: "Neues von Zoé" } },
  Q105: { labels: { de: "Etwas ganz anderes" } },
  Q106: { labels: { de: "Zwei Orte" } },
  Q107: { labels: { de: "Kommt noch" } },
  Q108: { labels: { de: "Über den Winter" } },
  Q901: { labels: { de: "Testland" } },
  Q200: { labels: { de: "Testmuseum", fr: "Musée du test" } },
  Q201: { labels: { de: "Zweites Haus" } },
  Q300: { labels: { de: "Blaues Quadrat", fr: "Carré bleu" } },
  Q301: { labels: { de: "Roter Kreis" } },
  Q900: { labels: { de: "Teststadt", en: "Test City" } },
  Q500: { labels: { de: "Farbenlehre" } },
  Q400: { labels: { mul: "Zoé Prüfer" }, aliases: ["Z. Muster"] },
  Q401: { labels: { de: "Ida Ohnewerk" } },
  Q302: { labels: { de: "Grüne Linie" } },
};
const year = new Date().getFullYear();
const exhibitions: Record<string, { venues: string[]; start: string; end: string; works: string[]; creators: string[] }> = {
  Q100: { venues: ["Q200"], start: "2020-01-01", end: "2099-12-31", works: ["Q300", "Q301"], creators: ["Q401"] },
  Q101: { venues: ["Q201"], start: "2019-01-01", end: "2019-06-30", works: ["Q300"], creators: [] },
  Q102: { venues: ["Q200"], start: "2018-01-01", end: "2018-06-30", works: [], creators: [] },
  Q103: { venues: ["Q200", "Q201"], start: "2017-01-01", end: "2017-12-31", works: [], creators: [] },
  Q104: { venues: ["Q200"], start: `${year - 1}-01-01`, end: `${year + 1}-12-31`, works: [], creators: ["Q400"] },
  Q105: { venues: ["Q201"], start: `${year - 1}-01-01`, end: `${year + 1}-06-30`, works: [], creators: [] },
  Q107: { venues: ["Q200"], start: `${year + 1}-02-01`, end: `${year + 1}-06-30`, works: [], creators: [] },
  Q108: { venues: ["Q201"], start: "2018-09-20", end: "2019-03-10", works: [], creators: [] },
  Q106: { venues: ["Q200", "Q201"], start: `${year - 1}-01-01`, end: `${year + 1}-06-30`, works: [], creators: [] },
};

/** Enough running exhibitions for lists with their own page. */
const MANY = Array.from({ length: 40 }, (_, i) => `Q${1000 + i}`);
MANY.forEach((id, i) => {
  names[id] = { labels: { de: `Probe ${i + 1}` } };
  exhibitions[id] = { venues: [i % 2 ? "Q201" : "Q200"], start: `${year - 1}-01-01`, end: `${year + 2}-01-${String(1 + (i % 28)).padStart(2, "0")}`, works: [], creators: [] };
});

const uri = (id: string) => ({ type: "uri", value: `http://www.wikidata.org/entity/${id}` });
const lit = (value: string, lang?: string) => ({ type: "literal", value, ...(lang ? { "xml:lang": lang } : {}) });

function answer(query: string, many: boolean): object[] {
  const listed = (variable: string): string[] =>
    new RegExp(`VALUES \\?${variable} \\{([^}]*)\\}`).exec(query)?.[1]?.match(/Q\d+/g) ?? [];
  if (query.includes("owl:sameAs")) return listed("ex").map((id) => ({ ex: uri(id), statements: lit("5") }));
  if (query.includes("P569")) {
    return listed("ex").includes("Q400")
      ? [{ birth: lit("1950-05-17T00:00:00Z"), birthPrecision: lit("11") }] : [];
  }
  if (query.includes("COUNT(DISTINCT ?work)")) return [{ count: lit(query.includes("wd:Q400 ") ? "7" : "0") }];
  if (query.includes("?work ?image")) {
    const file = (name: string) => ({ type: "uri", value: `http://commons.wikimedia.org/wiki/Special:FilePath/${name}` });
    return query.includes("wd:Q400 ")
      ? [{ work: uri("Q302"), image: file("Gr%C3%BCne%20Linie.png") }, { work: uri("Q301"), image: file("Ohne%20Lizenz.png") }]
      : [];
  }
  if (query.includes("?work wdt:P18 ?picture")) return query.includes("wd:Q400 ") ? [{ work: uri("Q300") }] : [];
  if (query.includes('BIND("depicts"')) {
    const row = (kind: string, value: object) => ({ kind: lit(kind), value });
    return query.includes("wd:Q300 ")
      ? [row("creator", uri("Q400")), row("material", uri("Q500")), row("height", lit("0.5")), row("width", lit("0.405")),
        row("image", { type: "uri", value: "http://commons.wikimedia.org/wiki/Special:FilePath/Gr%C3%BCne%20Linie.png" })]
      : [row("creator", uri("Q400"))];
  }
  if (query.includes("wd:Q300 wdt:P608")) return exhibitionRows(["Q100", "Q101"]);
  if (query.includes("wd:Q301 wdt:P608")) return exhibitionRows(["Q100"]);
  if (query.includes("wdt:P276 wd:Q200 ") && query.includes("wdt:P664 wd:Q200 ")) return exhibitionRows(["Q100", "Q102", "Q103", "Q105", "Q107"]);
  if (query.includes("wdt:P10661 wd:Q400 ")) return exhibitionRows(["Q100", "Q101", ...(many ? MANY : [])]);
  if (query.includes("wdt:P10661 wd:Q401 ")) return exhibitionRows(["Q100"]);
  if (query.includes("geof:distance") && query.includes("?until")) return exhibitionRows(["Q100", "Q103"]);
  if (query.includes("geof:distance")) {
    return [{ venue: uri("Q200"), location: lit("Point(8.4 49.01)"), count: lit("3") }];
  }
  if (query.includes("?until")) return exhibitionRows(["Q101", "Q104", "Q105", ...(many ? MANY : [])]);
  if (query.includes("?country")) {
    return [
      { item: uri("Q200"), country: uri("Q901") }, { item: uri("Q200"), location: lit("Point(8.4 49.01)") },
      { item: uri("Q201"), location: lit("Point(2.3 48.8)") },
    ];
  }
  if (query.includes('"creator" AS ?kind') && query.includes("?item")) {
    // With many, more recommendations than the preview has room for.
    return ["Q104", ...(many ? MANY.slice(0, 9) : [])].map((id) => ({ item: uri(id), kind: lit("creator"), value: uri("Q400") }));
  }
  if (query.includes('"movement" AS ?kind')) {
    return listed("item").filter((id) => id === "Q400" || id === "Q401").map((id) => ({ item: uri(id), kind: lit("person") }));
  }
  if (query.includes("?shows")) return [];
  if (query.includes("?cityDescription")) {
    return listed("city").includes("Q900") ? [{ city: uri("Q900"), cityDescription: lit("erfundene Stadt") }] : [];
  }
  if (query.includes("COUNT(DISTINCT ?ex)")) {
    return listed("venue").includes("Q200") ? [{ venue: uri("Q200"), count: lit("3") }] : [];
  }
  if (query.includes("schema:description")) {
    const rows: Record<string, [string, object][]> = {
      Q100: [
        ["description", lit("Kunstausstellung im Testmuseum", "de")],
        ["describedAt", { type: "uri", value: "https://www.testmuseum.example/farbe" }],
        ["subject", uri("Q500")],
        ["organizer", uri("Q200")],
      ],
      Q105: [["organizer", uri("Q200")]],
      Q101: [["description", lit("Ausstellung über Licht und erfundene Farben", "de")]],
      Q200: [
        ["description", lit("erfundenes Museum", "de")],
        ["website", { type: "uri", value: "https://www.testmuseum.example/" }],
        ["wikipedia", { type: "uri", value: "https://en.wikipedia.org/wiki/Testmuseum" }],
      ],
    };
    return listed("item").flatMap((id) => (rows[id] ?? []).map(([kind, value]) => ({ item: uri(id), kind: lit(kind), value })));
  }
  if (query.includes("?item")) {
    const all = !query.includes("LANG(?text)");
    return listed("item").flatMap((id) => [
      ...Object.entries(names[id]?.labels ?? {})
        .filter(([lang]) => all || ["de", "en", "fr", "it", "es", "pl", "lt", "uk", "ru", "tr", "ar", "mul"].includes(lang))
        .map(([lang, text]) => ({ item: uri(id), kind: lit("label"), text: lit(text, lang) })),
      ...(all ? [] : (names[id]?.aliases ?? []).map((text) => ({ item: uri(id), kind: lit("alias"), text: lit(text, "de") }))),
    ]);
  }
  if (query.includes("SELECT ?ex ?work")) {
    return listed("ex").flatMap((ex) =>
      (exhibitions[ex]?.works ?? []).map((work) => ({ ex: uri(ex), work: uri(work), creator: uri("Q400"),
        image: { type: "uri", value: `http://commons.wikimedia.org/wiki/Special:FilePath/${work === "Q300" ? "Gr%C3%BCne%20Linie" : "Ohne%20Lizenz"}.png` },
      })));
  }
  if (query.includes("SELECT DISTINCT ?ex ?creator")) {
    return listed("ex").flatMap((ex) =>
      (exhibitions[ex]?.creators ?? []).map((creator) => ({ ex: uri(ex), creator: uri(creator) })));
  }
  return exhibitionRows(listed("ex").length ? listed("ex") : ["Q100", "Q102", "Q103"]);
}

/** Wikidata's own search, by name or as full text. */
function find(params: URLSearchParams): object {
  const name = params.get("search");
  if (name !== null) {
    const id = { teststadt: "Q900", testmuseum: "Q200" }[name];
    return { search: id ? [{ id }] : [] };
  }
  const text = params.get("srsearch")!;
  const ids = text.includes("P31=Q33506") ? (text.startsWith("tesmuseum~") ? ["Q200"] : [])
    : !text.includes("P31=Q464980") ? []
    : text.startsWith("licht") ? ["Q101"]
    : text.startsWith("zoe") ? ["Q100", "Q101"]
    : text.startsWith("farbe") ? ["Q100"]
    : [];
  return { query: { search: ids.map((title) => ({ title })) } };
}

const exhibitionRows = (ids: string[]) =>
  ids.flatMap((id) =>
    (exhibitions[id]?.venues ?? []).map((venue) => ({
      ex: uri(id), venue: uri(venue),
      start: lit(`${exhibitions[id]!.start}T00:00:00Z`), startPrecision: lit("11"),
      end: lit(`${exhibitions[id]!.end}T00:00:00Z`), endPrecision: lit("11"),
    })));

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const thumb = "https://thumb.wikimedia.org/test/500px-Linie.png";
const pictures = {
  query: {
    pages: [
      {
        title: "File:Grüne Linie.png",
        imageinfo: [{
          thumburl: thumb, thumbwidth: 500, thumbheight: 400,
          descriptionurl: "https://commons.wikimedia.org/wiki/File:Linie.png",
          extmetadata: {
            Artist: { value: '<a href="//example.org">Foto Person</a><span style="display: none">versteckt</span><img src=x onerror="document.title=1">' },
            LicenseShortName: { value: "CC BY 4.0" },
            LicenseUrl: { value: "https://creativecommons.org/licenses/by/4.0" },
          },
        }],
      },
      { title: "File:Ohne Lizenz.png", imageinfo: [{ thumburl: thumb, thumbwidth: 5, thumbheight: 4, descriptionurl: thumb, extmetadata: {} }] },
    ],
  },
};

/** Stands in for Wikidata and Commons, and records every host the page contacts. */
export async function mockWikidata(context: BrowserContext) {
  const state = { down: false, hold: null as Promise<void> | null, many: false, picturesDown: false, hosts: new Set<string>(), queries: [] as string[] };
  context.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http")) state.hosts.add(url.host);
  });
  await context.route("https://query-next.wikidata.org/**", async (route) => {
    if (state.down) return route.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" } });
    const request = route.request();
    const query = request.method() === "POST"
      ? new URLSearchParams(request.postData() ?? "").get("query")!
      : new URL(request.url()).searchParams.get("query")!;
    state.queries.push(query);
    await state.hold;
    await route.fulfill({
      contentType: "application/sparql-results+json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ head: { vars: [] }, results: { bindings: answer(query, state.many) } }),
    });
  });
  await context.route("https://www.wikidata.org/w/api.php**", async (route) => {
    if (state.down) return route.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" } });
    const params = new URL(route.request().url()).searchParams;
    state.queries.push(params.toString());
    await route.fulfill({
      contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(find(params)),
    });
  });
  await context.route("https://commons.wikimedia.org/w/api.php**", (route) =>
    route.fulfill({
      status: state.picturesDown ? 503 : 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(pictures),
    }));
  await context.route("https://thumb.wikimedia.org/**", (route) => route.fulfill({ contentType: "image/png", body: PIXEL }));
  return state;
}
