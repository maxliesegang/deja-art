# Déjà Art

A PWA that tells you where you have seen an artwork before. Exhibitions, works and names come live from Wikidata. Your visits stay on your device.

## Development

```sh
npm install
npm run dev        # dev server
npm test           # unit tests (Vitest)
npx playwright install chromium webkit   # once
npm run test:e2e   # main flows against the real build, with Wikidata mocked
npm run build      # static build in dist/
```

Upload the contents of `dist/` to any web host; a subfolder works too. HTTPS is required for installation, offline use and location. Routing needs no server rules.

Every push to `main` is tested and published to GitHub Pages (`.github/workflows/deploy.yml`). In the repository settings, Pages must use "GitHub Actions" as its source. When changing the host, update the privacy text. Visits are stored per domain, so users must export them before a move and import them afterwards.

## Structure

| Folder | Purpose |
|---|---|
| `src/config.ts` | Name, tagline, limits |
| `src/domain` | Data model, search, matching, dates, export: pure functions |
| `src/wikidata` | Queries, network, parsing; pictures from Wikimedia Commons |
| `src/storage` | IndexedDB; visits are kept apart from the cache |
| `src/services` | Refreshing, saving visits, device features |
| `src/i18n` | One file per language: de, en, fr, it, es, pl, lt, uk, ru, tr, ar |
| `src/ui` | Interface |

## Decisions

- **Start page for people on site:** It first asks which exhibition you are in (nearby or by name). Once checked in, it shows that exhibition with the search for works right below. A check-in is simply a visit dated today, so it ends by itself. The text field there searches only the visits, on the device. While typing, a row right below it leads to the search for exhibitions and takes the text along, because people also type a museum or exhibition there when they want to add a visit. It stays in the same place whatever is found, and nothing is sent to Wikidata before it is tapped.
- **Tagline:** Stands below the name on the start page until the first visit is saved, to say what the app is for. After that, the space belongs to the search.
- **Two searches, kept apart:** The start page searches your visits, on the device only. "Find an exhibition" searches Wikidata.
- **Nearby:** Lists running exhibitions first, then museums, because few current exhibitions are recorded with an end date.
- **Discover:** Answers "what is worth seeing next?". It loads all running exhibitions worldwide in one go, plus those still to come that have an end date (86 and 22 on 1 January 2027). The request is the same for everyone; matching with visits and distances happen on the device. Entries without an end date are left out, because many of them closed long ago, and so are displays that run for more than ten years.
- **Recommendations:** Each names one reason and the visit behind it: known people or works, a shared subject or movement, or an artist who was shown together with a known one at least twice. That last one matters for contemporary art, where hardly any movements are recorded. A known museum is only a note, never a reason: it used to be almost the only match and made the list look random. The order weighs the strength of the reason, the distance and how long it is until the exhibition opens or closes. Repeated reasons count less. One place is kept for something new nearby. The weights in `src/domain/recommend.ts` were set by trying sets of real visits.
- **Pushing back:** A recommendation can be moved to the end of "For you" to make room for the next one. It is not a judgement, so nothing is learned from it. The list works like a stack of cards: nothing gets lost, and what was pushed back first returns first. The order is kept in the settings on the device and is not part of the export. The button only shows while something else can move up.
- **Remembered location:** "Discover" asks whether to keep it only after it was of use. It is rounded to about 1 km, stored on the device, never sent, and can be deleted under "More".
- **Overview, then complete list:** "Discover" shows the start of each section, and "Show all" leads to a page of its own. The worldwide list is only a link, because its start would show what ends tomorrow somewhere far away. Without visits or location, the best recorded exhibitions stand in. Growing lists in place took many taps and offered no way to narrow them down. The page shows everything at once, because the data is already on the device, with a filter from ten entries on; the worldwide list can also be grouped by country and includes visited exhibitions. Lists that are part of a page, such as the works of an exhibition, still grow in place, except for an artist's exhibitions.
- **Back:** Returns to the same place, with lists opened as far as before and filters on "Discover" kept. See `restoreScroll` in `src/ui/App.tsx` and `MoreList`.
- **Running exhibitions:** Lists show only the end, in bold during the last 14 days. "Discover" shows an exhibition once even if Wikidata has two entries for it.
- **One search field for exhibitions, no city setting:** It finds exhibitions, people, museums and cities worldwide. Recently opened cities appear as shortcuts.
- **Order of search results:** Running exhibitions first, then upcoming, then past, as on museum pages, because people also search for the one they are standing in.
- **Exact first, then tolerant:** If a search finds no museum or exhibition, a second round allows typing errors and extra words ("lousiana museum in kobenhaven") and says that nothing matched exactly. See `src/domain/query.ts`.
- **Extra details only if they say something:** Links, subjects and curators appear once recorded. `src/domain/description.ts` hides descriptions such as "art exhibition at ZKM".
- **Names instead of `title`:** Names are stored per language (`labels`), so the interface language can change offline. `inception` also allows decades and centuries.
- **Artist page:** Separates what was recorded in visited exhibitions from the rest of the artist's work. Of that, it shows up to 24 works with a free picture, then up to 60 without one as a plain list, both best known first. Pictures alone would hide most modern art: of Picasso's 60 best known works, 5 have one. It is a selection, because some artists have thousands; the total is shown. From ten exhibitions on, only the first five stand here and "Show all" leads to a page with a filter: Picasso has 388. A row at the top of long pages names the sections and jumps to them. No tabs: they would hide the visits, be almost empty for many artists and not make a list shorter. Once there are visits, the page also says if the artist is not among them.
- **Adding earlier visits:** "Where have you been?" is the way in for new users and stays the way to add more later. Pick a museum or city, tap what you have seen, and each tap saves a visit. There is no tour and no step that has to be finished. The bar below counts how many names can be looked up by now. A tap takes back only what was just added; older visits and those with a date of their own can only be changed in the dialog. The start page still asks first where you are, because people also open the app for the first time inside a museum.
- **Suggested dates:** Only what the exhibition's dates prove (`certainDate`): its year if it ran within one, its month if it ran within one, otherwise no date. A suggested day would be saved as a memory nobody has. "Today" is suggested only while the exhibition may be open, and never when adding earlier visits, because it would be a check-in. Day, month and year are separate fields, as a browser's date field opens at today, which means a lot of scrolling for a past exhibition. The month fills in the year if only one is possible.
- **Buttons for a visit:** "I'm here now" appears only while the exhibition may be open, "I was there" from its first day on. Without recorded dates, "I was there" stays.
- **Forgotten dates:** A visit without a date shows the period of the exhibition instead, as "Laufzeit: Feb.–Juli 2020", and its sticker the year with a question mark. This is only display; the saved date stays unknown. Lists sort such a visit by that period. The end is left out while the exhibition is still running. Where works and names were seen, the museum then leads and the period follows.
- **Exhibition page:** Answers in this order: what is it (head), was I there, what do I know from other visits, background, who, which works. Names are sorted by their number of recorded works, shown next to each name, so that the main ones come first. Works are sorted by the artist's name, because that is how a label is found. The venue in the head leads to the museum.
- **Location and organiser:** The location (P276) decides where an exhibition is: nearby, cities and check-in use nothing else. The organiser (P664) is recorded for less than half of all exhibitions, so it only adds: a museum page and the number in the search also count what the museum shows elsewhere. An exhibition page names the organisers unless the venue organised it alone. Then all of them stand there, the venue first, because Wikidata does not say who the main organiser is.
- **Inviting to add data:** A short question after the note on missing works, and nowhere else, because people in a museum want to look things up. It asks only for names: they go straight into the exhibition's entry (P10661), while a work needs an entry of its own. They also help the search most.
- **Work page:** Every work in a list leads to its own page: picture, your visits, details such as material and size, then the other recorded exhibitions. What an opened exhibition already told is shown at once, also offline.
- **Languages:** To add one, extend `LANGUAGES` in `src/domain/types.ts` and add a file in `src/i18n`; queries follow by themselves. Add its filler words to `src/domain/query.ts` and `description.ts`, and a Dexie version that has cached names loaded again. Names missing in a language fall back to Wikidata's default, then English.
- **Language choice:** A button with the current language, on the start page and under "More", opens the list. It is on the start page because someone who cannot read the current language would not find it elsewhere. Languages carry their own names, sorted the same way everywhere, and no flags, because a flag stands for a country. The first entry follows the device, which is also the default; only a chosen language is stored.
- **Polish, Lithuanian, Ukrainian, Russian:** Texts avoid forms about the user that would need a gender. Month names change with the grammatical case, so a month without a day stands after a colon or dash, never after a preposition. Cyrillic letters come from the device's own font.
- **Arabic:** The page runs right to left, so styles use `inline-start` and `inline-end` instead of left and right. Names from Wikidata are isolated, because they are often in Latin script. The font is the device's own, as Archivo has no Arabic letters. Digits are 0–9 everywhere.
- **Window title:** Each page is named after its heading, so that browser tabs, the history and screen readers tell pages apart.
- **Nothing found:** Often the visit is missing, not the work, so the search of visits then offers to add one.
- **Pictures:** Always credited with licence and, if known, author. Files without a stated licence are skipped. Work lists load thumbnails when an exhibition is opened. If at least a third of the works have one, they hang as a gallery, and the others become wall labels of the same size. Otherwise the list stays compact. If Commons is down, everything else still works.
- **Query service:** The app uses the new Wikidata Query Service (QLever), because the old one closes on 30 June 2027. Queries stick to standard SPARQL. Text search goes to the Wikidata API first, and the IDs found go into the query. Requests in a browser are limited to about 240 per minute for queries and 200 for the API.
- **Wikidata library:** `wikibase-sdk` is widely used but not an official Wikimedia package. The official `@wmde/wikibase-rest-api` only reads single entries and cannot find works by exhibition.
- **Design system:** One page head, one kind of row, one way to show a work. The rules are at the top of `src/ui/styles.css`.
- **Seen before:** Grouped by visit, so an exhibition is named once with its works below. What was only seen today comes last. If the search finds an artist by name, their works appear only there, those with a matching title first. The search shows no pictures, because loading them would tell Wikimedia what was searched for.
- **Controls:** React Aria Components for dialogs, selection and keyboard use. Styles are in `src/ui/styles.css`.
- **Network:** The build sets a Content Security Policy that allows only the app's own host, Wikidata (`query-next.wikidata.org`, `www.wikidata.org`) and Wikimedia Commons.
- **Not shown:** Art auctions and permanent exhibitions, although Wikidata lists them as subclasses of exhibition.

See [docs/data-check.md](docs/data-check.md) for what Wikidata covers.

## License

The code is under the [MIT License](LICENSE). Data from Wikidata is CC0; pictures from Wikimedia Commons keep their own licences.
