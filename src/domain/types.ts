export type Qid = `Q${number}`;

export const LANGUAGES = ["de", "en", "fr", "it", "es", "pl", "lt", "uk", "ru", "tr", "ar"] as const;
export type Lang = (typeof LANGUAGES)[number];

export interface FuzzyDate {
  value: string | null; // "2026-03-14", "2026-03", "2026" or null
  precision: "day" | "month" | "year" | "unknown";
}

/** Works are often dated only to a decade or century. `value` is then its first year. */
export interface Inception {
  value: string | null;
  precision: FuzzyDate["precision"] | "decade" | "century";
}

/** Names by language code. May hold codes beyond the interface languages, plus "mul". */
export type Labels = Record<string, string>;

export interface Named {
  id: Qid;
  labels: Labels;
}

/** Personal data. The only thing that is exported, and never touched by cache clearing. */
export interface Visit {
  id: string;
  exhibitionId: Qid;
  venueId: Qid | null;
  date: FuzzyDate;
  titleSnapshot: string;
  venueSnapshot: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What a list needs to know about an exhibition. */
export interface ExhibitionBase extends Named {
  venues: Named[];
  start: FuzzyDate;
  end: FuzzyDate;
}

/** A running exhibition with everything needed to compare it with the visits on the device. */
export interface CurrentExhibition {
  base: ExhibitionBase;
  workIds: Qid[];
  creatorIds: Qid[];
  subjectIds: Qid[];
  /** Everyone who takes part or is its subject. */
  artists: (Named & { movementIds: Qid[] })[];
  movements: Named[];
  company: Company[];
  countries: Named[];
  /** Where its venues are, as far as recorded. */
  positions: { lat: number; lon: number }[];
}

/** Two artists who were shown together before, in exhibitions small enough for that to mean something. */
export interface Company {
  artistId: Qid;
  withId: Qid;
  shows: number;
}

/** Optional background on an exhibition or a museum. */
export interface Info {
  descriptions: Labels;
  website: string | null;
  /** A page about it elsewhere (P973), often a press text or a catalogue. */
  describedAt: string | null;
  /** Article address by language. */
  wikipedia: Labels;
}

export interface Extra {
  info: Info;
  subjects: Named[];
  curators: Named[];
  /** Missing in entries stored before the app knew about organisers. Never says where the exhibition is. */
  organizers?: Named[];
  venues: Record<Qid, Info>;
}

export type PlaceKind = "city" | "museum";

export interface Exhibition extends ExhibitionBase {
  /** Null until the details have been loaded. */
  extra: Extra | null;
  workIds: Qid[];
  creatorIds: Qid[]; // union of P10661, P710 (people) and P170 of the works
  detailsFetchedAt: string | null;
}

export interface Work extends Named {
  searchTitles: string[];
  creatorIds: Qid[];
  inception: Inception;
  collections: Named[];
  /** File name on Wikimedia Commons. */
  imageFile: string | null;
}

export interface Creator extends Named {
  searchNames: string[];
  movementIds: Qid[];
}

/** A freely licensed picture on Wikimedia Commons, with what has to be credited. */
export interface Picture {
  url: string;
  width: number;
  height: number;
  /** The file's own page, with all details on origin and licence. */
  page: string;
  author: string | null;
  license: string;
  licenseUrl: string | null;
}

export interface PicturedWork extends Named {
  inception: Inception;
  /** Null if there is no free one, or while pictures could not be loaded. */
  picture: Picture | null;
}

/** A work's own page. `Work` is the short form used in lists and for searching. */
export interface WorkDetails extends Named {
  creators: Named[];
  inception: Inception;
  materials: Named[];
  depicts: Named[];
  collections: Named[];
  /** In centimetres. */
  size: { height: number; width: number } | null;
  info: Info;
  picture: Picture | null;
  pictureFailed: boolean;
  exhibitionIds: Qid[];
  fetchedAt: string;
}

/** An artist's own page. `Creator` is the short form used for searching. */
export interface Artist extends Named {
  birth: Inception;
  death: Inception;
  info: Info;
  /** Every recorded work, with or without a picture. */
  workCount: number;
  /** A selection, best known first: those with a picture, then those without. */
  works: PicturedWork[];
  picturesFailed: boolean;
  exhibitionIds: Qid[];
  fetchedAt: string;
}
