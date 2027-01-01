/** The only place where the (provisional) name is defined. The tagline here is for the manifest; the start page has it per language. */
export const APP_NAME = "Déjà Art";
export const APP_TAGLINE = "Wo war das noch mal?";

export const SPARQL_ENDPOINT = "https://query-next.wikidata.org/sparql";
export const WIKIDATA_API = "https://www.wikidata.org/w/api.php";
export const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
/** Where Commons serves pictures from. */
export const PICTURE_ORIGINS = ["https://upload.wikimedia.org", "https://thumb.wikimedia.org"];
export const WIKIDATA_URL = "https://www.wikidata.org/";
export const WIKIDATA_ENTITY_URL = "https://www.wikidata.org/wiki/";

export const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Running exhibitions change more often than anything else. */
export const CURRENT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** What counts as near on the page of running exhibitions: worth a day trip. */
export const DAY_TRIP_KM = 100;

/** How much an exhibition has to have in common with the visits to be recommended, see `domain/recommend.ts`. */
export const MIN_SCORE = 0.5;

/** From this many days before its end, an exhibition is marked as ending soon. */
export const ENDS_SOON_DAYS = 14;

/** So many entries introduce a list that has its own page. */
export const PREVIEW_ROWS = 5;

/** From this many exhibitions on, a filter is quicker than scrolling. */
export const FILTER_FROM = 10;

/** Nearby search: first radius, and the wider one offered afterwards. */
export const NEARBY_RADII_KM = [15, 50] as const;

/** Shortcuts below the empty search field. */
export const MAX_RECENT_CITIES = 5;
