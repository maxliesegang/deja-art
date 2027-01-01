import type { Position } from "../domain/geo";
import { LANGUAGES, type Lang, type Qid } from "../domain/types";

const values = (ids: readonly Qid[]) => ids.map((id) => `wd:${id}`).join(" ");

/**
 * Restricts ?ex to exhibitions. Art auctions are formally a subclass of exhibition,
 * and permanent exhibitions are out of scope.
 */
const IS_EXHIBITION = `
  ?ex wdt:P31 ?class .
  FILTER(?class NOT IN (wd:Q74570489, wd:Q5402268))
  ?class wdt:P279* wd:Q464980 .`;

export const inCity = (city: Qid) => `{ SELECT DISTINCT ?ex WHERE {
  { ?place wdt:P131* wd:${city} . }
  UNION
  # Some institutions only state where they are based.
  { ?place wdt:P159 wd:${city} . }
  ?ex wdt:P276 ?place .
  ${IS_EXHIBITION}
} }`;

/** Shown in the museum or organised by it elsewhere, say while its building is closed. Few entries name an organiser. */
export const atVenue = (venue: Qid) => `{ SELECT DISTINCT ?ex WHERE {
  { ?ex wdt:P276 wd:${venue} . } UNION { ?ex wdt:P664 wd:${venue} . }
  ${IS_EXHIBITION}
} }`;

export const withIds = (ids: readonly Qid[]) => `VALUES ?ex { ${values(ids)} }`;

/** Most used exhibition classes; the full text search cannot follow subclasses itself. */
export const SEARCHED_CLASSES: Qid[] = [
  "Q464980", "Q29023906", "Q59861107", "Q667276", "Q936821", "Q3433300", "Q3470124", "Q262478",
];
export const HUMAN: Qid = "Q5";
/** Museum, art museum, art gallery. */
export const VENUE_CLASSES: Qid[] = ["Q33506", "Q207694", "Q1007870"];

/** Keeps letters and digits only, so user input can neither break the query nor use operators. */
export const sanitizeSearch = (input: string) =>
  input.toLowerCase()
    // The Turkish "İ" becomes an "i" with a second dot.
    .replaceAll("i\u0307", "i")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim().slice(0, 100);

/** The tilde makes the full text search accept typing errors. */
export const searchTerms = (words: readonly string[], fuzzy: boolean) =>
  words.map((word) => (fuzzy && word.length > 3 ? `${word}~` : word)).join(" ");

/** Sorted, because the block is used several times per query and has to pick the same entries. Finds the entries themselves, and exhibitions that one of the people took part in, is the subject of or has a work in. */
export const matching = (exhibitions: readonly Qid[], people: readonly Qid[]) => `{ SELECT DISTINCT ?ex WHERE {
  { VALUES ?ex { ${values(exhibitions)} } }
  UNION
  { VALUES ?person { ${values(people)} }
    { ?ex wdt:P710 ?person . } UNION { ?ex wdt:P10661 ?person . } UNION { ?ex wdt:P921 ?person . }
    UNION { ?work wdt:P170 ?person . ?work wdt:P608 ?ex . } }
  ${IS_EXHIBITION}
} ORDER BY ?ex LIMIT 300 }`;

/** Those that showed or organised exhibitions, as on their own page, whatever kind of institution they are. Cities are found separately. */
export const venuesQuery = (ids: readonly Qid[], limit: number) => `
SELECT ?venue (COUNT(DISTINCT ?ex) AS ?count) WHERE {
  VALUES ?venue { ${values(ids)} }
  FILTER NOT EXISTS { ?venue wdt:P31 ?settlement . ?settlement wdt:P279* wd:Q486972 . }
  # People can be organisers too.
  FILTER NOT EXISTS { ?venue wdt:P31 wd:Q5 . }
  { ?ex wdt:P276 ?venue . } UNION { ?ex wdt:P664 ?venue . }
  ${IS_EXHIBITION}
} GROUP BY ?venue ORDER BY DESC(?count) LIMIT ${limit}`;

const timeOf = (property: string, name: string, item = "ex") => `
    ?${item} p:${property} ?${name}Statement .
    ?${name}Statement a wikibase:BestRank ; psv:${property} ?${name}Node .
    ?${name}Node wikibase:timeValue ?${name} ; wikibase:timePrecision ?${name}Precision .`;

/** Exhibitions a person took part in, is the subject of or has a work in. */
export const withArtist = (artist: Qid) => `{ SELECT DISTINCT ?ex WHERE {
  { ?ex wdt:P10661 wd:${artist} . } UNION { ?ex wdt:P710 wd:${artist} . } UNION { ?ex wdt:P921 wd:${artist} . }
  UNION { ?work wdt:P170 wd:${artist} . ?work wdt:P608 ?ex . }
  ${IS_EXHIBITION}
} }`;

/** Exhibitions a work was shown in. */
export const withWork = (work: Qid) => `{ SELECT DISTINCT ?ex WHERE {
  wd:${work} wdt:P608 ?ex .
  ${IS_EXHIBITION}
} }`;

/** Measurements are normalised to metres (Q11573). */
const measure = (property: string) => `p:${property} ?statement . ?statement a wikibase:BestRank ; psn:${property} ?node .
    ?node wikibase:quantityUnit wd:Q11573 ; wikibase:quantityAmount ?value .`;

/** One row per value. */
export const workQuery = (work: Qid) => {
  const values = [
    ["creator", "wdt:P170 ?value ."], ["material", "wdt:P186 ?value ."], ["depicts", "wdt:P180 ?value ."],
    ["collection", "wdt:P195 ?value ."], ["image", "wdt:P18 ?value ."],
    ["height", measure("P2048")], ["width", measure("P2049")],
  ];
  return `
SELECT ?kind ?value ?inception ?inceptionPrecision WHERE {
  ${values.map(([kind, pattern]) => `{ wd:${work} ${pattern} BIND("${kind}" AS ?kind) }`).join("\n  UNION\n  ")}
  UNION
  { VALUES ?work { wd:${work} } ${timeOf("P571", "inception", "work")} }
}`;
};

export const lifeQuery = (artist: Qid) => `
SELECT ?birth ?birthPrecision ?death ?deathPrecision WHERE {
  { ${withIds([artist])} ${timeOf("P569", "birth")} }
  UNION
  { ${withIds([artist])} ${timeOf("P570", "death")} }
}`;

export const workCountQuery = (artist: Qid) => `
SELECT (COUNT(DISTINCT ?work) AS ?count) WHERE { ?work wdt:P170 wd:${artist} . }`;

/** Works with a picture. The number of Wikipedia articles stands in for how well known they are. */
export const picturedWorksQuery = (artist: Qid, limit: number) => {
  const works = `{ SELECT ?work (SAMPLE(?file) AS ?image) (SAMPLE(?sitelinks) AS ?links) WHERE {
    ?work wdt:P170 wd:${artist} ; wdt:P18 ?file ; wikibase:sitelinks ?sitelinks .
  } GROUP BY ?work ORDER BY DESC(?links) ?work LIMIT ${limit} }`;
  return `
SELECT ?work ?image ?links ?inception ?inceptionPrecision WHERE {
  { ${works} }
  UNION
  { ${works} ${timeOf("P571", "inception", "work")} }
} ORDER BY DESC(?links) ?work`;
};

/** The best known of those without a picture. For many living artists, these are all there is. */
export const unpicturedWorksQuery = (artist: Qid, limit: number) => {
  const works = `{ SELECT DISTINCT ?work ?links WHERE {
    ?work wdt:P170 wd:${artist} ; wikibase:sitelinks ?links .
    FILTER NOT EXISTS { ?work wdt:P18 ?picture . }
  } ORDER BY DESC(?links) ?work LIMIT ${limit} }`;
  return `
SELECT ?work ?links ?inception ?inceptionPrecision WHERE {
  { ${works} }
  UNION
  { ${works} ${timeOf("P571", "inception", "work")} }
} ORDER BY DESC(?links) ?work`;
};

/** `selection` is one of the blocks above and binds ?ex. Dates come in rows of their own: as OPTIONAL they take several seconds. */
export const exhibitionsQuery = (selection: string) => `
SELECT ?ex ?venue ?start ?startPrecision ?end ?endPrecision WHERE {
  { ${selection} OPTIONAL { ?ex wdt:P276 ?venue . } }
  UNION
  { ${selection} ${timeOf("P580", "start")} }
  UNION
  { ${selection} ${timeOf("P582", "end")} }
}`;

/** Merged entries redirect via owl:sameAs; deleted ones have no statement count. */
export const resolveQuery = (ids: readonly Qid[]) => `
SELECT ?ex ?target ?statements WHERE {
  ${withIds(ids)}
  OPTIONAL { ?ex owl:sameAs ?target . }
  OPTIONAL { ?ex wikibase:statements ?statements . }
}`;

export const worksQuery = (ids: readonly Qid[]) => {
  const works = `${withIds(ids)} ?work wdt:P608 ?ex . FILTER NOT EXISTS { ?work wdt:P31 wd:Q5 . }`;
  const details = [
    "", "?work wdt:P170 ?creator .", timeOf("P571", "inception", "work"),
    "?work wdt:P195 ?collection .", "?work wdt:P18 ?image .",
  ];
  return `
SELECT ?ex ?work ?creator ?inception ?inceptionPrecision ?collection ?image WHERE {
  ${details.map((detail) => `{ ${works} ${detail} }`).join("\n  UNION\n  ")}
}`;
};

export const creatorsQuery = (ids: readonly Qid[]) => `
SELECT DISTINCT ?ex ?creator WHERE {
  ${withIds(ids)}
  { ?ex wdt:P10661 ?creator . }
  UNION
  { ?ex wdt:P710 ?creator . ?creator wdt:P31 wd:Q5 . }
}`;

const quoted = (codes: readonly string[]) => codes.map((code) => `"${code}"`).join(", ");
const LANGUAGE_FILTER = `FILTER(LANG(?text) IN (${quoted([...LANGUAGES, "mul"])}))`;

/** The IDs are repeated in every branch: listed once in front, the query takes ten times as long. */
const perItem = (ids: readonly Qid[], branches: string[]) =>
  branches.map((branch) => `{ VALUES ?item { ${values(ids)} } ${branch} }`).join("\n  UNION\n  ");

export const labelsQuery = (ids: readonly Qid[]) => `
SELECT ?item ?kind ?text WHERE {
  ${perItem(ids, [
    `?item rdfs:label ?text . ${LANGUAGE_FILTER} BIND("label" AS ?kind)`,
    `?item wdt:P1476 ?text . BIND("title" AS ?kind)`,
    `?item skos:altLabel ?text . ${LANGUAGE_FILTER} BIND("alias" AS ?kind)`,
  ])}
}`;

/** Many exhibitions only have, say, a Dutch label. Asked for the leftovers only. */
export const anyLabelQuery = (ids: readonly Qid[]) => `
SELECT ?item ?kind ?text WHERE {
  VALUES ?item { ${values(ids)} }
  ?item rdfs:label ?text .
  BIND("label" AS ?kind)
}`;

const around = (center: Position, radiusKm: number) => `?venue wdt:P625 ?point .
  FILTER(geof:distance(?point, "Point(${center.lon} ${center.lat})"^^geo:wktLiteral) <= ${radiusKm})`;

/** Ends this year or later: an end known only by year counts as 1 January, so the device checks the exact dates. */
export const recentlyNearby = (center: Position, radiusKm: number, year: number) => `{ SELECT DISTINCT ?ex WHERE {
  ${around(center, radiusKm)}
  ?ex wdt:P276 ?venue ; wdt:P582 ?until .
  FILTER(?until >= "${year}-01-01T00:00:00Z"^^xsd:dateTime)
  ${IS_EXHIBITION}
} }`;

/** The same for everyone, so it says nothing about who asks. The device checks the exact dates, see above. */
export const recentlyAnywhere = (year: number) => `{ SELECT DISTINCT ?ex WHERE {
  ?ex wdt:P582 ?until .
  FILTER(?until >= "${year}-01-01T00:00:00Z"^^xsd:dateTime)
  ${IS_EXHIBITION}
} }`;

/** What an exhibition can have in common with a visit. */
export const connectionsQuery = (ids: readonly Qid[]) => `
SELECT DISTINCT ?item ?kind ?value WHERE {
  ${perItem(ids, [
    `?item wdt:P10661 ?value . BIND("creator" AS ?kind)`,
    `?item wdt:P710 ?value . ?value wdt:P31 wd:Q5 . BIND("creator" AS ?kind)`,
    `?work wdt:P608 ?item ; wdt:P170 ?value . BIND("creator" AS ?kind)`,
    `?value wdt:P608 ?item . FILTER NOT EXISTS { ?value wdt:P31 wd:Q5 . } BIND("work" AS ?kind)`,
    `?item wdt:P921 ?value . BIND("subject" AS ?kind)`,
  ])}
}`;

/** Who of them is a person, and the movements they belong to. */
export const traitsQuery = (ids: readonly Qid[]) => `
SELECT DISTINCT ?item ?kind ?value WHERE {
  ${perItem(ids, [
    `?item wdt:P31 wd:Q5 . BIND("person" AS ?kind)`,
    `?item wdt:P135 ?value . BIND("movement" AS ?kind)`,
  ])}
}`;

/** In a survey of hundreds of artists, being shown together says little. */
const MAX_COMPANY = 40;

/** Who was shown together at least twice. One exhibition alone connects almost anyone. */
export const companyQuery = (artists: readonly Qid[]) => `
SELECT ?item ?other (COUNT(DISTINCT ?ex) AS ?shows) WHERE {
  { SELECT ?ex WHERE {
    { SELECT DISTINCT ?ex WHERE { VALUES ?artist { ${values(artists)} } ?ex wdt:P10661 ?artist . } }
    ?ex wdt:P10661 ?everyone .
  } GROUP BY ?ex HAVING (COUNT(DISTINCT ?everyone) <= ${MAX_COMPANY}) }
  VALUES ?item { ${values(artists)} }
  ?ex wdt:P10661 ?item , ?other .
  FILTER(?other != ?item)
} GROUP BY ?item ?other HAVING (COUNT(DISTINCT ?ex) >= 2)`;

export const locationsQuery = (venues: readonly Qid[]) => `
SELECT ?item ?country ?location WHERE {
  ${perItem(venues, ["?item wdt:P17 ?country .", "?item wdt:P625 ?location ."])}
}`;

export const nearbyVenuesQuery = (center: Position, radiusKm: number) => `
SELECT ?venue (SAMPLE(?point) AS ?location) (COUNT(DISTINCT ?ex) AS ?count) WHERE {
  ${around(center, radiusKm)}
  ?ex wdt:P276 ?venue .
  ${IS_EXHIBITION}
} GROUP BY ?venue`;

/** Places people live in, best known first, with a description to tell namesakes apart. */
export const citiesQuery = (ids: readonly Qid[], lang: Lang) => `
SELECT ?city ?cityDescription WHERE {
  { SELECT DISTINCT ?city ?links WHERE {
    VALUES ?city { ${values(ids)} }
    FILTER EXISTS { ?city wdt:P31 ?class . ?class wdt:P279* wd:Q486972 . }
    ?city wikibase:sitelinks ?links .
  } ORDER BY DESC(?links) LIMIT 8 }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "${[...new Set([lang, "mul", "en", ...LANGUAGES])].join(",")}" . }
} ORDER BY DESC(?links)`;

const WIKIPEDIAS = LANGUAGES.map((l) => `<https://${l}.wikipedia.org/>`).join(", ");

/** Background for exhibitions and museums. */
export const infoQuery = (ids: readonly Qid[]) => `
SELECT ?item ?kind ?value WHERE {
  ${perItem(ids, [
    `?item schema:description ?value . FILTER(LANG(?value) IN (${quoted(LANGUAGES)})) BIND("description" AS ?kind)`,
    `?value schema:about ?item ; schema:isPartOf ?wiki . FILTER(?wiki IN (${WIKIPEDIAS})) BIND("wikipedia" AS ?kind)`,
    `?item wdt:P856 ?value . BIND("website" AS ?kind)`,
    `?item wdt:P973 ?value . BIND("describedAt" AS ?kind)`,
    `?item wdt:P921 ?value . BIND("subject" AS ?kind)`,
    `?item wdt:P1640 ?value . BIND("curator" AS ?kind)`,
    `?item wdt:P664 ?value . BIND("organizer" AS ?kind)`,
  ])}
}`;
