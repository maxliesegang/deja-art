import { isItemId } from "wikibase-sdk";
import { UNKNOWN_DATE, dateRange, fromWikidataTime, toFuzzyDate } from "../domain/fuzzyDate";
import type { Position } from "../domain/geo";
import type { ExhibitionBase, FuzzyDate, Inception, Info, Labels, Qid } from "../domain/types";
import type { Row } from "./client";

/** Null for missing and for "unknown value", which Wikidata returns as a blank node. */
export function qidOf(row: Row, key: string): Qid | null {
  const id = row[key]?.value.replace("http://www.wikidata.org/entity/", "");
  return isItemId(id) ? id : null;
}

export function timeOf(row: Row, key: string): Inception {
  const time = row[key]?.value;
  return time ? fromWikidataTime(time, Number(row[`${key}Precision`]?.value)) : UNKNOWN_DATE;
}

const earlier = (a: Inception, b: Inception): Inception =>
  a.value === null || (b.value !== null && b.value < a.value) ? b : a;

/** Rows come in no fixed order; of several dates always takes the earliest. */
export const earliestOf = (rows: Row[], key: string): Inception =>
  rows.map((row) => timeOf(row, key)).reduce(earlier, UNKNOWN_DATE);

function pushUnique<T>(list: T[], item: T | null) {
  if (item !== null && !list.includes(item)) list.push(item);
}

const safeUrl = (value: string | undefined) =>
  value && /^https?:\/\//i.test(value) && URL.canParse(value) ? value : null;

export type RawExhibition = Omit<ExhibitionBase, "labels" | "venues"> & { venueIds: Qid[] };

/** One row per combination of values becomes one entry per exhibition. */
export function parseExhibitions(rows: Row[]): RawExhibition[] {
  const result = new Map<Qid, RawExhibition>();
  const pick = (current: FuzzyDate, next: FuzzyDate, edge: "first" | "last"): FuzzyDate => {
    const a = dateRange(current);
    const b = dateRange(next);
    if (!a) return next;
    if (!b) return current;
    return edge === "first" ? (b.first < a.first ? next : current) : b.last > a.last ? next : current;
  };
  for (const row of rows) {
    const id = qidOf(row, "ex");
    if (!id) continue;
    const entry = result.get(id) ?? {
      id, venueIds: [], start: UNKNOWN_DATE, end: UNKNOWN_DATE,
    };
    pushUnique(entry.venueIds, qidOf(row, "venue"));
    entry.start = pick(entry.start, toFuzzyDate(timeOf(row, "start")), "first");
    entry.end = pick(entry.end, toFuzzyDate(timeOf(row, "end")), "last");
    result.set(id, entry);
  }
  return [...result.values()];
}

export interface RawWork {
  id: Qid;
  creatorIds: Qid[];
  collectionIds: Qid[];
  inception: Inception;
  imageFile: string | null;
}

export function parseWorks(rows: Row[]): { works: Map<Qid, RawWork>; byExhibition: Map<Qid, Qid[]> } {
  const works = new Map<Qid, RawWork>();
  const byExhibition = new Map<Qid, Qid[]>();
  for (const row of rows) {
    const id = qidOf(row, "work");
    const exhibition = qidOf(row, "ex");
    if (!id || !exhibition) continue;
    const work = works.get(id) ?? {
      id, creatorIds: [], collectionIds: [], inception: UNKNOWN_DATE, imageFile: null,
    };
    pushUnique(work.creatorIds, qidOf(row, "creator"));
    pushUnique(work.collectionIds, qidOf(row, "collection"));
    work.inception = earlier(work.inception, timeOf(row, "inception"));
    // Rows come in no fixed order; of several pictures always take the same one.
    const file = fileNameOf(row.image?.value);
    if (file && (work.imageFile === null || file < work.imageFile)) work.imageFile = file;
    works.set(id, work);
    const list = byExhibition.get(exhibition) ?? [];
    pushUnique(list, id);
    byExhibition.set(exhibition, list);
  }
  return { works, byExhibition };
}

export function parseCreators(rows: Row[]): Map<Qid, Qid[]> {
  const result = new Map<Qid, Qid[]>();
  for (const row of rows) {
    const exhibition = qidOf(row, "ex");
    if (!exhibition) continue;
    const list = result.get(exhibition) ?? [];
    pushUnique(list, qidOf(row, "creator"));
    result.set(exhibition, list);
  }
  return result;
}

export const emptyInfo = (): Info => ({ descriptions: {}, website: null, describedAt: null, wikipedia: {} });

export interface RawInfo extends Info {
  subjectIds: Qid[];
  curatorIds: Qid[];
  organizerIds: Qid[];
}

/** Of several addresses always takes the same one: secure first, then the shortest. */
const byPreference = (a: string, b: string) =>
  Number(b.startsWith("https:")) - Number(a.startsWith("https:")) || a.length - b.length || a.localeCompare(b);

export function parseInfo(rows: Row[]): Map<Qid, RawInfo> {
  const result = new Map<Qid, RawInfo>();
  for (const row of rows) {
    const id = qidOf(row, "item");
    const value = row.value;
    if (!id || !value) continue;
    const info = result.get(id) ?? { ...emptyInfo(), subjectIds: [], curatorIds: [], organizerIds: [] };
    result.set(id, info);
    const url = safeUrl(value.value);
    const kind = row.kind?.value;
    if (kind === "description") info.descriptions[value["xml:lang"] ?? "und"] = value.value;
    if (kind === "subject") pushUnique(info.subjectIds, qidOf(row, "value"));
    if (kind === "curator") pushUnique(info.curatorIds, qidOf(row, "value"));
    if (kind === "organizer") pushUnique(info.organizerIds, qidOf(row, "value"));
    if (url && kind === "wikipedia") info.wikipedia[new URL(url).hostname.split(".")[0]!] = url;
    if (url && (kind === "website" || kind === "describedAt")) {
      info[kind] = [url, info[kind] ?? url].sort(byPreference)[0]!;
    }
  }
  return result;
}

export interface RawWorkDetails {
  creatorIds: Qid[];
  materialIds: Qid[];
  depictsIds: Qid[];
  collectionIds: Qid[];
  file: string | null;
  size: { height: number; width: number } | null;
  inception: Inception;
}

export function parseWorkDetails(rows: Row[]): RawWorkDetails {
  const of = (kind: string) => rows.filter((row) => row.kind?.value === kind);
  const ids = (kind: string) => [...new Set(of(kind).flatMap((row) => qidOf(row, "value") ?? []))];
  // Of several measurements the smallest is the work itself, the others include its frame.
  const centimetres = (kind: string) => {
    const metres = of(kind).map((row) => Number(row.value?.value)).filter((value) => value > 0);
    return metres.length > 0 ? Math.round(Math.min(...metres) * 1000) / 10 : null;
  };
  const height = centimetres("height");
  const width = centimetres("width");
  return {
    creatorIds: ids("creator"), materialIds: ids("material"), depictsIds: ids("depicts"), collectionIds: ids("collection"),
    // The same choice as in lists.
    file: of("image").flatMap((row) => fileNameOf(row.value?.value) ?? []).sort()[0] ?? null,
    size: height && width ? { height, width } : null,
    inception: earliestOf(rows, "inception"),
  };
}

export interface Names {
  labels: Labels;
  /** Every distinct name: labels, original titles and aliases. */
  all: string[];
}

export function parseLabels(rows: Row[]): Map<Qid, Names> {
  const result = new Map<Qid, Names>();
  const titles = new Map<Qid, Labels>();
  for (const row of rows) {
    const id = qidOf(row, "item");
    const text = row.text;
    if (!id || !text) continue;
    const names = result.get(id) ?? { labels: {}, all: [] };
    result.set(id, names);
    pushUnique(names.all, text.value);
    const lang = text["xml:lang"] ?? "und";
    if (row.kind?.value === "label") names.labels[lang] ??= text.value;
    if (row.kind?.value === "title") {
      const own = titles.get(id) ?? {};
      own[lang] ??= text.value;
      titles.set(id, own);
    }
  }
  // The recorded title (P1476) wins over the label in the same language.
  for (const [id, own] of titles) Object.assign(result.get(id)!.labels, own);
  return result;
}

export function parseResolved(rows: Row[]): { redirects: Map<Qid, Qid>; missing: Set<Qid> } {
  const redirects = new Map<Qid, Qid>();
  const missing = new Set<Qid>();
  for (const row of rows) {
    const id = qidOf(row, "ex");
    if (!id) continue;
    const target = qidOf(row, "target");
    if (target) redirects.set(id, target);
    else if (!row.statements) missing.add(id);
  }
  return { redirects, missing };
}

/** "Point(8.68 50.11)": longitude first. */
export function parsePoint(value: string | undefined): Position | null {
  const match = /^Point\((-?[\d.]+(?:E-?\d+)?) (-?[\d.]+(?:E-?\d+)?)\)$/i.exec(value ?? "");
  return match ? { lon: Number(match[1]), lat: Number(match[2]) } : null;
}

/** The file name in ".../Special:FilePath/Some%20name.jpg". */
export function fileNameOf(value: string | undefined): string | null {
  const encoded = /\/Special:FilePath\/(.+)$/.exec(value ?? "")?.[1];
  if (!encoded) return null;
  try {
    return decodeURIComponent(encoded).replaceAll("_", " ");
  } catch {
    return null;
  }
}

export interface RawPicturedWork {
  id: Qid;
  file: string;
  inception: Inception;
}

/** Keeps the order in which the works first appear. */
/** `file` is empty for works without a picture. */
export function parseArtistWorks(rows: Row[]): RawPicturedWork[] {
  const result = new Map<Qid, RawPicturedWork>();
  for (const row of rows) {
    const id = qidOf(row, "work");
    if (!id) continue;
    const file = fileNameOf(row.image?.value);
    const work = result.get(id) ?? { id, file: "", inception: UNKNOWN_DATE };
    if (file && (!work.file || file < work.file)) work.file = file;
    work.inception = earlier(work.inception, timeOf(row, "inception"));
    result.set(id, work);
  }
  return [...result.values()];
}
