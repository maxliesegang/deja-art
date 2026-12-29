# Wikidata coverage check

As of 29 December 2026. All figures come from queries against `https://query.wikidata.org/sparql`, the old query service. The app has since moved to `query-next.wikidata.org`; results were compared and match, but the timings and the query below apply to the old service only.

Changes from the original brief:

- The default city is **Karlsruhe** (Q1040), not Hamburg. Any other city can be chosen in the app. Frankfurt was checked first, so many figures below are from there.
- The interface is available in German, English, French, Italian and Spanish from the start.
- "Near me" finds museums and their exhibitions from the device's location.

## Karlsruhe

| | Count |
|---|---|
| Exhibitions | 307 |
| at the ZKM | 176 |
| at the Badischer Kunstverein | 107 |
| with at least one work | 2 (3 works in total) |
| with a directly recorded artist | 120 (206 different artists) |
| running | 1: [The Story That Never Ends](https://www.wikidata.org/wiki/Q138505627), ZKM, until May 2028 |

For now, searching in Karlsruhe therefore finds mostly names and hardly any works. Adding works from the running ZKM exhibition would help most: on the work, set P608 (exhibition history) to Q138505627 and add a reference.

## Frankfurt

The technology works, but the data for Frankfurt is thin and mostly ends in 2018.

| Frankfurt am Main | Count |
|---|---|
| Exhibitions | 532 |
| with at least one work | 21 |
| with at least five works | 7 |
| with a directly recorded artist (P10661, P710) | 132 |
| with a work or an artist | 150 (28%) |
| running or upcoming | 0 |
| starting in 2023 or later | 4 |
| different works / artists | 188 / 156 |
| artists in at least two exhibitions | 3 |
| works in at least two exhibitions | 1 |

What this means for the app:

- "Running first" is currently empty in Frankfurt.
- "I was there" with today's date has no matching exhibition there.
- "You probably know" almost never shows anything if all visits were in Frankfurt.

About 470 of the 532 exhibitions belong to five institutions: Museum für Moderne Kunst (110), Deutsches Architekturmuseum (109), Portikus (107), Frankfurter Kunstverein (97) and Museum Angewandte Kunst (46). None of the five has entries after 2018. Almost all newer entries are for the Städel (15) and the Schirn (8).

## Other cities

| City | Exhibitions | with works | with ≥ 5 works | with work or artist | running/upcoming | since 2023 |
|---|---|---|---|---|---|---|
| Frankfurt | 532 | 21 | 7 | 150 | 0 | 4 |
| Hamburg | 368 | 29 | 2 | 161 | 0 | 1 |
| Berlin | 1094 | 70 | 16 | 412 | 0 | 12 |
| Munich | 774 | 43 | 12 | 248 | 1 | 15 |
| Cologne | 1023 | 29 | 9 | 168 | 0 | 27 |
| Vienna | 574 | 26 | 5 | 136 | 1 | 8 |

Running exhibitions are missing everywhere: only 78 entries worldwide have an end date of today or later. Switching cities does not solve this.

## Good examples

| Entry | Exhibition | Place | Works | Artists of the works |
|---|---|---|---|---|
| [Q124359002](https://www.wikidata.org/wiki/Q124359002) | Fantastische Frauen (2020) | Schirn, Frankfurt | 35 | 16 |
| [Q130377723](https://www.wikidata.org/wiki/Q130377723) | Städel \| Frauen (2024) | Städel, Frankfurt | 23 | 13 |
| [Q124360140](https://www.wikidata.org/wiki/Q124360140) | Lyonel Feininger. Retrospektive (2023/24) | Schirn, Frankfurt | 12 | 1 |
| [Q59545875](https://www.wikidata.org/wiki/Q59545875) | Le Cubisme (2018/19) | Galerie 1 | 139 | 33 |
| [Q106864554](https://www.wikidata.org/wiki/Q106864554) | Lovis Corinth und die Geburt der Moderne (2008/09) | Paris, Leipzig, Regensburg | 134 | 1 |

A good stress test is [Q119812329](https://www.wikidata.org/wiki/Q119812329) (The Garden, Nationalmuseum Stockholm): 305 works, 84 of them without an artist, many without a title in our five languages.

## Properties

| ID | Label | Finding |
|---|---|---|
| P608 | exhibition history | Set on the work, as expected; 49,183 statements. Its description also allows it on people, so the filter against Q5 is still needed. |
| P10661 | exhibited creator | Confirmed. 55,517 statements on 4,062 entries. The value can also be an organisation. |
| P710 | participant | A general property, so the filter for people is still needed. |
| Q464980 | exhibition | Its description also covers permanent displays. |

## Queries

1. **Exhibitions of a city: corrected.** The version in the brief fails for Hamburg and Frankfurt with a `TimeoutException`, HTTP status 200 and incomplete JSON. The version below takes about 3 seconds. The app now uses an extended form in `src/wikidata/queries.ts`. It also finds institutions that only state a headquarters (P159) in the city, such as the Badischer Kunstverein, and leaves out art auctions and permanent exhibitions. With it, Frankfurt has 533 entries.
2. **Works:** runs unchanged, 1.2 seconds for 13 exhibitions together.
3. **Artists:** runs unchanged, 0.7 seconds.

Requests from Chrome with a different origin (localhost) work. The service sends `access-control-allow-origin: *`. Safari and Firefox have not been tested.

```sparql
SELECT ?ex ?exLabel ?venue ?venueLabel ?start ?end ?website WHERE {
  { SELECT DISTINCT ?ex ?venue WHERE {
      hint:Query hint:optimizer "None" .
      ?venue wdt:P131* wd:Q1794 .
      ?ex wdt:P276 ?venue .
      ?ex wdt:P31 ?class .
      ?class wdt:P279* wd:Q464980 .
  } }
  OPTIONAL { ?ex wdt:P580 ?start . }
  OPTIONAL { ?ex wdt:P582 ?end . }
  OPTIONAL { ?ex wdt:P856 ?website . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "de,en,fr,it,es,mul,nl" . }
}
```

## What the implementation has to handle

- **Titles in other languages:** 462 of the 532 Frankfurt exhibitions have no title in de, en, fr or mul, mostly just a Dutch one. Only one has no title at all. Hence the order: interface language, `mul` (default for all languages), the other four languages, then any language.
- **Cut-off responses:** Status 200 does not mean success. Unreadable JSON counts as an error, and the old data is kept.
- **Date precision:** `wdt:` turns "1890" into 1 January 1890. The precision is in `psv:…/wikibase:timePrecision`. Works can also be dated to a decade, century or millennium, so the data model has its own type, `Inception`.
- **Several venues:** 12 Frankfurt entries. The period covers the whole tour, not one stop. "Munch og Frankrike" (Paris, Oslo, Frankfurt), for example, runs from September 1991 to August 1992.
- **Probably duplicates:** Q112120771 (5 works) and Q112861961 (35 works) seem to be the same Mithras exhibition.
- **City instead of venue:** 6 entries name "Frankfurt am Main" instead of a museum.

## Extra details

Number of entries with each detail, measured on 29 December 2026:

| | Karlsruhe | Frankfurt | Berlin |
|---|---|---|---|
| Exhibitions | 307 | 533 | 1077 |
| with website (P856) | 3 | 8 | 34 |
| with a page elsewhere (P973) | 1 | 17 | 59 |
| with Wikipedia article | 3 | 8 | 47 |
| with subject (P921) | 12 | 43 | 100 |
| with curators (P1640) | 1 | 8 | 16 |
| Venues with exhibitions | 69 | 87 | 189 |
| with website | 64 | 78 | 142 |
| with German Wikipedia article | 64 | 78 | 166 |

Almost all exhibitions have a description, but for 474 of the 533 in Frankfurt it is just "Kunstausstellung" (art exhibition).

## Nearby search

This is technically possible: `wikibase:around` finds 19 places with exhibitions within 15 km of central Frankfurt, sorted by distance, in about 6 seconds. The search sends coordinates to Wikimedia. The app therefore asks for the location only when a button is pressed, rounds it to 0.1 degrees (about 10 km) before sending, calculates the exact distance on the device and stores none of it.
