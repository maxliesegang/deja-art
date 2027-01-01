import { compareNewestFirst, dateRange, UNKNOWN_DATE } from "./fuzzyDate";
import { tokenize, normalize } from "./text";
import type { Exhibition, ExhibitionBase, FuzzyDate, Named } from "./types";

type Period = Pick<ExhibitionBase, "start" | "end">;

export type Phase = "running" | "upcoming" | "past" | "undated";

/** Only calls an exhibition running if both start and end are known. */
export function phaseOf(exhibition: Period, today: string): Phase {
  const start = dateRange(exhibition.start);
  const end = dateRange(exhibition.end);
  if (end && end.last < today) return "past";
  if (start && start.first > today) return "upcoming";
  if (start && end) return "running";
  // An old start without an end says nothing about today; list it by its start date.
  return start ? "past" : "undated";
}

/** Only if the exact last day is recorded. */
export const endsWithin = ({ end }: Period, days: number, today: string): boolean =>
  end.precision === "day" && end.value !== null && end.value >= today
  && Date.parse(end.value) - Date.parse(today) <= days * 24 * 60 * 60 * 1000;

/** When a visit without a date can have been. An end still to come is left out, because it says nothing about the past. */
export function visitWindow({ start, end }: Period, today: string): Period | null {
  const last = dateRange(end)?.last;
  const past: FuzzyDate = last && last <= today ? end : UNKNOWN_DATE;
  return start.value === null && past.value === null ? null : { start, end: past };
}

/** What the exhibition's dates alone say about an earlier visit. Never claims more than is certain: a run across two years leaves the date open. */
export function certainDate({ start, end }: Period, today: string): FuzzyDate {
  const first = dateRange(start)?.first;
  const ended = dateRange(end)?.last ?? today;
  const last = ended < today ? ended : today;
  if (!first || first > last) return UNKNOWN_DATE;
  // Today would be a check-in.
  if (first === last && last < today) return { value: first, precision: "day" };
  if (first.slice(0, 7) === last.slice(0, 7)) return { value: first.slice(0, 7), precision: "month" };
  return first.slice(0, 4) === last.slice(0, 4) ? { value: first.slice(0, 4), precision: "year" } : UNKNOWN_DATE;
}

/** The only year in which the exhibition was open in this month ("01" to "12"), or null. */
export function yearOfMonth({ start, end }: Period, month: string): string | null {
  const first = dateRange(start)?.first.slice(0, 7);
  const last = dateRange(end)?.last.slice(0, 7);
  if (!first || !last) return null;
  const years = [...new Set([first.slice(0, 4), last.slice(0, 4)])];
  // In a run of three years or more, every month comes up more than once.
  if (Number(years.at(-1)) - Number(years[0]) > 1) return null;
  const open = years.filter((year) => `${year}-${month}` >= first && `${year}-${month}` <= last);
  return open.length === 1 ? open[0]! : null;
}

const MAX_YEARS = 10;

/** Not permanent: some collection displays have an end date like 2090. */
export function isTemporary(exhibition: Period): boolean {
  const start = dateRange(exhibition.start);
  const end = dateRange(exhibition.end);
  return start !== null && end !== null && Number(end.last.slice(0, 4)) - Number(start.first.slice(0, 4)) <= MAX_YEARS;
}

export const isCurrent = (exhibition: Period, today: string): boolean =>
  phaseOf(exhibition, today) === "running" && isTemporary(exhibition);

/** Whether someone could be standing in it now. Many current exhibitions have no recorded end. */
export function mayBeOpen(exhibition: ExhibitionBase, today: string): boolean {
  if (phaseOf(exhibition, today) === "running") return true;
  const start = dateRange(exhibition.start);
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  return exhibition.end.value === null && start !== null && start.first <= today && start.last >= yearAgo;
}

/** Whether a visit is possible at all. Without a start date, nothing speaks against it. */
export function mayHaveOpened({ start }: Period, today: string): boolean {
  const first = dateRange(start)?.first;
  return !first || first <= today;
}

const ORDER: Phase[] = ["running", "upcoming", "past", "undated"];

/** Running first, then upcoming, then past by date, undated last. */
export function groupByPhase<T extends ExhibitionBase>(
  exhibitions: T[],
  today: string,
): { phase: Phase; items: T[] }[] {
  const endOrStart = (e: T) => (e.end.value === null ? e.start : e.end);
  return ORDER.map((phase) => ({
    phase,
    items: exhibitions
      .filter((exhibition) => phaseOf(exhibition, today) === phase)
      .sort((a, b) => {
        const order = compareNewestFirst(endOrStart(a), endOrStart(b));
        return phase === "running" || phase === "upcoming" ? -order : order;
      }),
  })).filter(({ items }) => items.length > 0);
}

/** Empty if the venue organised it alone, as most museums do. Otherwise all of them, the venue first: Wikidata names no main organiser. */
export function organizersToShow({ venues, extra }: Pick<Exhibition, "venues" | "extra">): Named[] {
  const organizers = extra?.organizers ?? [];
  const isVenue = ({ id }: Named) => venues.some((venue) => venue.id === id);
  return organizers.every(isVenue) ? [] : [...organizers].sort((a, b) => Number(isVenue(b)) - Number(isVenue(a)));
}

/** Hits in title or venue first, then those only connected to the words; both in the order of `groupByPhase`. */
export function rankMatches<T extends ExhibitionBase>(exhibitions: T[], input: string, today: string): { direct: T[]; other: T[] } {
  const sorted = groupByPhase(exhibitions, today).flatMap(({ items }) => items);
  const direct = filterExhibitions(sorted, input);
  const found = new Set(direct);
  return { direct, other: sorted.filter((exhibition) => !found.has(exhibition)) };
}

export function filterExhibitions<T extends ExhibitionBase>(exhibitions: T[], input: string): T[] {
  return filterByNames(exhibitions, input, (exhibition) => [exhibition, ...exhibition.venues]);
}

/** Every word has to appear in one of the names, in any language. */
export function filterByNames<T>(items: T[], input: string, namesOf: (item: T) => Pick<Named, "labels">[]): T[] {
  const tokens = tokenize(input);
  if (tokens.length === 0) return items;
  return items.filter((item) => {
    const text = normalize(namesOf(item).flatMap(({ labels }) => Object.values(labels)).join(" "));
    return tokens.every((token) => text.includes(token));
  });
}
