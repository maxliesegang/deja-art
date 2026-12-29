import type { Position } from "../domain/geo";
import type { Lang, Qid } from "../domain/types";

const values = (ids: readonly Qid[]) => ids.map((id) => `wd:${id}`).join(" ");

/**
 * Restricts ?ex to exhibitions. Art auctions are formally a subclass of exhibition,
 * and permanent exhibitions are out of scope.
 */
const IS_EXHIBITION = `
  ?ex wdt:P31 ?class .
  FILTER(?class NOT IN (wd:Q74570489, wd:Q5402268))
  ?class wdt:P279* wd:Q464980 .`;

// The optimizer picks a join order that times out for whole cities, hence the hint.
const FIXED_ORDER = `hint:Query hint:optimizer "None" .`;

export const inCity = (city: Qid) => `{ SELECT DISTINCT ?ex WHERE {
  ${FIXED_ORDER}
  { ?place wdt:P131* wd:${city} . }
  UNION
  # Some institutions only state where they are based.
  { ?place wdt:P159 wd:${city} . }
  ?ex wdt:P276 ?place .
  ${IS_EXHIBITION}
} }`;

export const atVenue = (venue: Qid) => `{ SELECT DISTINCT ?ex WHERE {
  ${FIXED_ORDER}
  ?ex wdt:P276 wd:${venue} .
  ${IS_EXHIBITION}
} }`;

export const withIds = (ids: readonly Qid[]) => `VALUES ?ex { ${values(ids)} }`;

/** Most used exhibition classes; the full text search cannot follow subclasses itself. */
const SEARCHED_CLASSES = [
  "Q464980", "Q29023906", "Q59861107", "Q667276", "Q936821", "Q3433300", "Q3470124", "Q262478",
];
/** Museum, art museum, art gallery. */
const VENUE_CLASSES = ["Q33506", "Q207694", "Q1007870"];

const fullText = (variable: string, text: string, classes: string[], limit: number) => `
  SERVICE wikibase:mwapi {
    bd:serviceParam wikibase:api "Search" ; wikibase:endpoint "www.wikidata.org" ;
      mwapi:srsearch "${text} haswbstatement:${classes.map((id) => `P31=${id}`).join("|")}" ;
      wikibase:limit ${limit} .
    ?${variable} wikibase:apiOutputItem mwapi:title .
  }`;

/** Keeps letters and digits only, so user input can neither break the query nor use operators. */
export const sanitizeSearch = (input: string) =>
  input.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim().slice(0, 100);

/** The tilde makes the full text search accept typing errors. */
const searchTerms = (words: readonly string[], fuzzy: boolean) =>
  words.map((word) => (fuzzy && word.length > 3 ? `${word}~` : word)).join(" ");

const union = (blocks: string[]) => blocks.map((block) => `{ ${block} }`).join("\n    UNION\n    ");

/** Matches the entry's own text, or a person who took part, is its subject or has a work in it. */
export const matchingText = (words: readonly string[], fuzzy = false) => {
  const text = searchTerms(words, fuzzy);
  return `{ SELECT DISTINCT ?ex WHERE {
  ${FIXED_ORDER}
  { ${fullText("ex", text, SEARCHED_CLASSES, 100)} }
  UNION
  { ${fullText("person", text, ["Q5"], 10)}
    { ?ex wdt:P710 ?person . } UNION { ?ex wdt:P10661 ?person . } UNION { ?ex wdt:P921 ?person . }
    UNION { ?work wdt:P170 ?person . ?work wdt:P608 ?ex . } }
  ${IS_EXHIBITION}
} LIMIT 300 }`;
};

const entitySearch = (variable: string, text: string, lang: Lang) => `
  SERVICE wikibase:mwapi {
    bd:serviceParam wikibase:api "EntitySearch" ; wikibase:endpoint "www.wikidata.org" ;
      mwapi:search "${text}" ; mwapi:language "${lang}" ; wikibase:limit 20 .
    ?${variable} wikibase:apiOutputItem mwapi:item .
  }`;

/** Venues with recorded exhibitions, whatever kind of institution they are. Cities are found separately. */
export const museumsQuery = (text: string, words: readonly string[], lang: Lang) =>
  venuesQuery([entitySearch("venue", text, lang), fullText("venue", searchTerms(words, false), VENUE_CLASSES, 20)], 8);

/** Any one of the words is enough and may be misspelt, so the caller has to pick the best. */
export const similarMuseumsQuery = (words: readonly string[]) =>
  venuesQuery(words.map((word) => fullText("venue", searchTerms([word], true), VENUE_CLASSES, 50)), 100);

const venuesQuery = (searches: string[], limit: number) => `
SELECT ?venue (COUNT(DISTINCT ?ex) AS ?count) WHERE {
  ${FIXED_ORDER}
  { SELECT DISTINCT ?venue WHERE {
    ${union(searches)}
  } }
  FILTER NOT EXISTS { ?venue wdt:P31 ?settlement . ?settlement wdt:P279* wd:Q486972 . }
  ?ex wdt:P276 ?venue .
  ${IS_EXHIBITION}
} GROUP BY ?venue ORDER BY DESC(?count) LIMIT ${limit}`;

const time = (property: string, name: string) => `OPTIONAL {
    ?ex p:${property} ?${name}Statement .
    ?${name}Statement a wikibase:BestRank ; psv:${property} ?${name}Node .
    ?${name}Node wikibase:timeValue ?${name} ; wikibase:timePrecision ?${name}Precision .
  }`;

/** Exhibitions a person took part in, is the subject of or has a work in. */
export const withArtist = (artist: Qid) => `{ SELECT DISTINCT ?ex WHERE {
  ${FIXED_ORDER}
  { ?ex wdt:P10661 wd:${artist} . } UNION { ?ex wdt:P710 wd:${artist} . } UNION { ?ex wdt:P921 wd:${artist} . }
  UNION { ?work wdt:P170 wd:${artist} . ?work wdt:P608 ?ex . }
  ${IS_EXHIBITION}
} }`;

export const lifeQuery = (artist: Qid) => `
SELECT ?birth ?birthPrecision ?death ?deathPrecision WHERE {
  ${withIds([artist])}
  ${time("P569", "birth")}
  ${time("P570", "death")}
}`;

export const workCountQuery = (artist: Qid) => `
SELECT (COUNT(DISTINCT ?work) AS ?count) WHERE { ?work wdt:P170 wd:${artist} . }`;

/** Works with a picture. The number of Wikipedia articles stands in for how well known they are. */
export const picturedWorksQuery = (artist: Qid, limit: number) => `
SELECT ?work ?image ?links ?inception ?inceptionPrecision WHERE {
  { SELECT ?work (SAMPLE(?file) AS ?image) (SAMPLE(?sitelinks) AS ?links) WHERE {
    ?work wdt:P170 wd:${artist} ; wdt:P18 ?file ; wikibase:sitelinks ?sitelinks .
  } GROUP BY ?work ORDER BY DESC(?links) ?work LIMIT ${limit} }
  OPTIONAL {
    ?work p:P571 ?statement .
    ?statement a wikibase:BestRank ; psv:P571 ?node .
    ?node wikibase:timeValue ?inception ; wikibase:timePrecision ?inceptionPrecision .
  }
} ORDER BY DESC(?links) ?work`;

/** `selection` is one of the blocks above and binds ?ex. */
export const exhibitionsQuery = (selection: string) => `
SELECT ?ex ?venue ?start ?startPrecision ?end ?endPrecision WHERE {
  ${selection}
  OPTIONAL { ?ex wdt:P276 ?venue . }
  ${time("P580", "start")}
  ${time("P582", "end")}
}`;

/** Merged entries redirect via owl:sameAs; deleted ones have no statement count. */
export const resolveQuery = (ids: readonly Qid[]) => `
SELECT ?ex ?target ?statements WHERE {
  ${withIds(ids)}
  OPTIONAL { ?ex owl:sameAs ?target . }
  OPTIONAL { ?ex wikibase:statements ?statements . }
}`;

export const worksQuery = (ids: readonly Qid[]) => `
SELECT ?ex ?work ?creator ?inception ?inceptionPrecision ?collection ?image WHERE {
  ${withIds(ids)}
  ?work wdt:P608 ?ex .
  FILTER NOT EXISTS { ?work wdt:P31 wd:Q5 . }
  OPTIONAL { ?work wdt:P170 ?creator . }
  OPTIONAL {
    ?work p:P571 ?statement .
    ?statement a wikibase:BestRank ; psv:P571 ?node .
    ?node wikibase:timeValue ?inception ; wikibase:timePrecision ?inceptionPrecision .
  }
  OPTIONAL { ?work wdt:P195 ?collection . }
  OPTIONAL { ?work wdt:P18 ?image . }
}`;

export const creatorsQuery = (ids: readonly Qid[]) => `
SELECT DISTINCT ?ex ?creator WHERE {
  ${withIds(ids)}
  { ?ex wdt:P10661 ?creator . }
  UNION
  { ?ex wdt:P710 ?creator . ?creator wdt:P31 wd:Q5 . }
}`;

const LANGUAGE_FILTER = `FILTER(LANG(?text) IN ("de", "en", "fr", "it", "es", "mul"))`;

export const labelsQuery = (ids: readonly Qid[]) => `
SELECT ?item ?kind ?text WHERE {
  VALUES ?item { ${values(ids)} }
  { ?item rdfs:label ?text . ${LANGUAGE_FILTER} BIND("label" AS ?kind) }
  UNION
  { ?item wdt:P1476 ?text . BIND("title" AS ?kind) }
  UNION
  { ?item skos:altLabel ?text . ${LANGUAGE_FILTER} BIND("alias" AS ?kind) }
}`;

/** Many exhibitions only have, say, a Dutch label. Asked for the leftovers only. */
export const anyLabelQuery = (ids: readonly Qid[]) => `
SELECT ?item ?kind ?text WHERE {
  VALUES ?item { ${values(ids)} }
  ?item rdfs:label ?text .
  BIND("label" AS ?kind)
}`;

const around = (center: Position, radiusKm: number) => `SERVICE wikibase:around {
    ?venue wdt:P625 ?point .
    bd:serviceParam wikibase:center "Point(${center.lon} ${center.lat})"^^geo:wktLiteral ;
      wikibase:radius "${radiusKm}" .
  }`;

/** Ends this year or later: an end known only by year counts as 1 January, so the device checks the exact dates. */
export const recentlyNearby = (center: Position, radiusKm: number, year: number) => `{ SELECT DISTINCT ?ex WHERE {
  ${FIXED_ORDER}
  ${around(center, radiusKm)}
  ?ex wdt:P276 ?venue ; wdt:P582 ?until .
  FILTER(?until >= "${year}-01-01T00:00:00Z"^^xsd:dateTime)
  ${IS_EXHIBITION}
} }`;

export const nearbyVenuesQuery = (center: Position, radiusKm: number) => `
SELECT ?venue (SAMPLE(?point) AS ?location) (COUNT(DISTINCT ?ex) AS ?count) WHERE {
  ${FIXED_ORDER}
  ${around(center, radiusKm)}
  ?ex wdt:P276 ?venue .
  ${IS_EXHIBITION}
} GROUP BY ?venue`;

/** Places people live in, best known first, with a description to tell namesakes apart. */
export const citiesQuery = (texts: readonly string[], lang: Lang) => `
SELECT ?city ?cityDescription WHERE {
  { SELECT DISTINCT ?city ?links WHERE {
    ${FIXED_ORDER}
    ${union(texts.map((text) => entitySearch("city", text, lang)))}
    FILTER EXISTS { ?city wdt:P31 ?class . ?class wdt:P279* wd:Q486972 . }
    ?city wikibase:sitelinks ?links .
  } ORDER BY DESC(?links) LIMIT 8 }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "${lang},mul,en,de,fr,it,es" . }
} ORDER BY DESC(?links)`;

/** Background for exhibitions and museums. */
export const infoQuery = (ids: readonly Qid[]) => `
SELECT ?item ?kind ?value WHERE {
  VALUES ?item { ${values(ids)} }
  { ?item schema:description ?value . FILTER(LANG(?value) IN ("de", "en", "fr", "it", "es")) BIND("description" AS ?kind) }
  UNION
  { ?value schema:about ?item ; schema:isPartOf ?wiki .
    FILTER(?wiki IN (${["de", "en", "fr", "it", "es"].map((l) => `<https://${l}.wikipedia.org/>`).join(", ")}))
    BIND("wikipedia" AS ?kind) }
  UNION
  { ?item wdt:P856 ?value . BIND("website" AS ?kind) }
  UNION
  { ?item wdt:P973 ?value . BIND("describedAt" AS ?kind) }
  UNION
  { ?item wdt:P921 ?value . BIND("subject" AS ?kind) }
  UNION
  { ?item wdt:P1640 ?value . BIND("curator" AS ?kind) }
}`;
