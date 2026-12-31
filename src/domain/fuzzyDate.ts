import { localeOf } from "./locale";
import type { FuzzyDate, Inception, Lang } from "./types";

export const UNKNOWN_DATE: FuzzyDate = { value: null, precision: "unknown" };

const PATTERNS = {
  day: /^\d{4}-\d{2}-\d{2}$/,
  month: /^\d{4}-\d{2}$/,
  year: /^\d{4}$/,
} as const;

export function isValidFuzzyDate(input: unknown): input is FuzzyDate {
  if (typeof input !== "object" || input === null) return false;
  const { value, precision } = input as Record<string, unknown>;
  if (precision === "unknown") return value === null;
  if (precision !== "day" && precision !== "month" && precision !== "year") return false;
  if (typeof value !== "string" || !PATTERNS[precision].test(value)) return false;
  const [year = 0, month = 1, day = 1] = value.split("-").map(Number);
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year, month - 1, day);
  return year > 0 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Today in the device's time zone. */
export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** First and last possible day, for comparisons. */
export function dateRange(date: FuzzyDate): { first: string; last: string } | null {
  if (date.value === null) return null;
  if (date.precision === "day") return { first: date.value, last: date.value };
  // "31" is only used in string comparison, so shorter months do not matter.
  if (date.precision === "month") return { first: `${date.value}-01`, last: `${date.value}-31` };
  return { first: `${date.value}-01-01`, last: `${date.value}-12-31` };
}

/** Newest first, unknown dates last. */
export function compareNewestFirst(a: FuzzyDate, b: FuzzyDate): number {
  const left = dateRange(a)?.last ?? "";
  const right = dateRange(b)?.last ?? "";
  return left === right ? 0 : left < right ? 1 : -1;
}

/** Formats only what is known, so a month never turns into an invented day. */
export function formatFuzzyDate(date: FuzzyDate, lang: Lang): string | null {
  if (date.value === null) return null;
  const [year = 0, month = 1, day = 1] = date.value.split("-").map(Number);
  if (date.precision === "year") return String(year);
  const instant = new Date(Date.UTC(2000, month - 1, day));
  instant.setUTCFullYear(year, month - 1, day);
  return new Intl.DateTimeFormat(localeOf(lang), {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    ...(date.precision === "day" ? { day: "numeric" } : {}),
  }).format(instant);
}

/** A short form such as "Feb.–Juli 2020". Days are left out; years are used if a month is not known. */
export function formatMonths(start: FuzzyDate, end: FuzzyDate, lang: Lang): string {
  const known = [start, end].flatMap(({ value }) => value ?? []);
  const month = known.every((value) => value.length > 4) ? { month: "short" as const } : {};
  const format = new Intl.DateTimeFormat(localeOf(lang), { timeZone: "UTC", year: "numeric", ...month });
  const [from, to] = known.map((value) => Date.parse(value));
  if (from === undefined) return "";
  return to === undefined || to < from ? format.format(from) : format.formatRange(from, to);
}

/** Converts Wikidata's time value and precision (9 year, 10 month, 11 day). */
export function fromWikidataTime(time: string, precision: number): Inception {
  const match = /^\+?(\d{4})-(\d{2})-(\d{2})T/.exec(time);
  // Dates BCE and precisions coarser than a century are left unknown on purpose.
  if (!match || Number(match[1]) === 0) return UNKNOWN_DATE;
  const [, year = "", month = "", day = ""] = match;
  if (precision >= 11) return { value: `${year}-${month}-${day}`, precision: "day" };
  if (precision === 10) return { value: `${year}-${month}`, precision: "month" };
  if (precision === 9) return { value: year, precision: "year" };
  const pad = (n: number) => String(n).padStart(4, "0");
  if (precision === 8) {
    return { value: pad(Math.floor(Number(year) / 10) * 10), precision: "decade" };
  }
  if (precision === 7) {
    return { value: pad((Math.ceil(Number(year) / 100) - 1) * 100 + 1), precision: "century" };
  }
  return UNKNOWN_DATE;
}

/** Same for dates that cannot be coarser than a year in our model. */
export function toFuzzyDate(date: Inception): FuzzyDate {
  return date.precision === "decade" || date.precision === "century"
    ? UNKNOWN_DATE
    : { value: date.value, precision: date.precision };
}
