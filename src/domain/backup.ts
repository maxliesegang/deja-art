import { isValidFuzzyDate } from "./fuzzyDate";
import type { Qid, Visit } from "./types";

/** Independent of the app name, which may still change. */
const FORMAT = "exhibition-visits";
const VERSION = 1;

export interface Backup {
  format: typeof FORMAT;
  version: typeof VERSION;
  exportedAt: string;
  visits: Visit[];
}

export function createBackup(visits: Visit[], exportedAt: string): Backup {
  return { format: FORMAT, version: VERSION, exportedAt, visits };
}

export type ParseResult =
  | { ok: true; visits: Visit[] }
  | { ok: false; reason: "not-a-backup" | "newer-version" | "invalid-visit" };

const isString = (value: unknown): value is string => typeof value === "string";
export const isValidQid = (value: unknown): value is Qid => isString(value) && /^Q[1-9]\d*$/.test(value);
const isTimestamp = (value: unknown): value is string =>
  isString(value) && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));

function parseVisit(input: unknown): Visit | null {
  if (typeof input !== "object" || input === null) return null;
  const v = input as Record<string, unknown>;
  if (
    !isString(v.id) || v.id === "" ||
    !isValidQid(v.exhibitionId) ||
    !(v.venueId === null || isValidQid(v.venueId)) ||
    !isValidFuzzyDate(v.date) ||
    !isString(v.titleSnapshot) ||
    !(v.venueSnapshot === null || isString(v.venueSnapshot)) ||
    !isTimestamp(v.createdAt) ||
    !isTimestamp(v.updatedAt)
  ) {
    return null;
  }
  // Copy known fields only, so nothing else from the file reaches the database.
  return {
    id: v.id,
    exhibitionId: v.exhibitionId,
    venueId: v.venueId,
    date: { value: v.date.value, precision: v.date.precision },
    titleSnapshot: v.titleSnapshot,
    venueSnapshot: v.venueSnapshot,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
  };
}

/** All or nothing: one broken visit rejects the whole file. */
export function parseBackup(text: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: "not-a-backup" };
  }
  if (typeof data !== "object" || data === null) return { ok: false, reason: "not-a-backup" };
  const { format, version, visits } = data as Record<string, unknown>;
  if (format !== FORMAT || typeof version !== "number" || !Array.isArray(visits)) {
    return { ok: false, reason: "not-a-backup" };
  }
  if (version > VERSION) return { ok: false, reason: "newer-version" };
  const parsed = visits.map(parseVisit);
  if (parsed.some((visit) => visit === null)) return { ok: false, reason: "invalid-visit" };
  return { ok: true, visits: parsed as Visit[] };
}
