import { createContext, useContext } from "react";
import { pickLabel } from "../domain/labels";
import type { Creator, ExhibitionBase, FuzzyDate, Inception, Labels, Lang, Named, Qid, Visit, Work } from "../domain/types";
import { visitWindow } from "../domain/exhibitions";
import { formatFuzzyDate, formatMonths, todayIso } from "../domain/fuzzyDate";
import type { Library } from "../domain/sightings";
import { messages, type Messages } from "../i18n";
import type { Nearby } from "./nearby";
import type { Settings } from "./settings";
import { WikidataError } from "../wikidata/client";

interface AppContext {
  settings: Settings;
  update: (change: Partial<Settings>) => void;
  library: Library | undefined;
  online: boolean;
  nearby: Nearby;
}

export const AppContext = createContext<AppContext | null>(null);

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error("AppContext is missing");
  const { lang } = context.settings;
  return { ...context, lang, t: messages[lang], format: createFormat(lang, messages[lang]) };
}

function createFormat(lang: Lang, t: Messages) {
  const name = (item: { id: Qid; labels: Labels }) => pickLabel(item.labels, lang) ?? t.common.untitled(item.id);
  const date = (value: FuzzyDate) => formatFuzzyDate(value, lang) ?? t.common.unknownDate;
  /** Stands in for the date of a visit nobody remembers exactly. */
  const run = (exhibition: ExhibitionBase): string | null => {
    const window = visitWindow(exhibition, todayIso());
    if (!window) return null;
    const months = formatMonths(window.start, window.end, lang)
      // Breaks after the dash only. Intl uses several kinds of spaces.
      .replace(/\s/g, "\u00a0").replace("–\u00a0", "– ");
    return t.visit.run(window.end.value === null ? t.common.from(months)
      : window.start.value === null ? t.common.until(months) : months);
  };
  return {
    name,
    date,
    run,
    names: (items: Named[]) => items.map(name).join(", "),
    /** Breaks between the dates only, never within one. */
    period: (start: FuzzyDate, end: FuzzyDate): string | null => {
      const from = formatFuzzyDate(start, lang)?.replaceAll(" ", "\u00a0");
      const to = formatFuzzyDate(end, lang)?.replaceAll(" ", "\u00a0");
      if (from && to) return from === to ? from : `${from} – ${to}`;
      if (from) return t.common.from(from);
      return to ? t.common.until(to) : null;
    },
    /** While an exhibition is running, only its end matters. */
    ends: (end: FuzzyDate): string | null => {
      const to = formatFuzzyDate(end, lang);
      return to && end.precision !== "unknown" ? t.exhibitions.ends(to, end.precision) : null;
    },
    inception: ({ value, precision }: Inception): string | null => {
      if (value === null) return null;
      if (precision === "decade") return t.common.decade(Number(value));
      if (precision === "century") return t.common.century(Math.ceil(Number(value) / 100));
      return formatFuzzyDate({ value, precision }, lang);
    },
    creators: (work: Work, all: Map<Qid, Creator> | Creator[]): string => {
      const list = Array.isArray(all) ? all : work.creatorIds.flatMap((id) => all.get(id) ?? []);
      return list.length ? list.map(name).join(", ") : t.common.unknownCreator;
    },
    size: ({ height, width }: { height: number; width: number }) => {
      const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
      return `${number.format(height)} × ${number.format(width)} cm`;
    },
    /** Current names if loaded, otherwise what was stored with the visit. */
    visit: (visit: Visit, library: Library | undefined) => {
      const exhibition = library?.exhibitions.get(visit.exhibitionId);
      const venue = exhibition?.venues.find(({ id }) => id === visit.venueId);
      return {
        title: (exhibition && pickLabel(exhibition.labels, lang)) ?? visit.titleSnapshot,
        venue: (venue && pickLabel(venue.labels, lang)) ?? visit.venueSnapshot,
        date: (visit.date.value === null && exhibition && run(exhibition)) || date(visit.date),
      };
    },
    timestamp: (iso: string) =>
      new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)),
    distance: (km: number) =>
      new Intl.NumberFormat(lang, {
        style: "unit", unit: "kilometer", maximumFractionDigits: km < 10 ? 1 : 0,
      }).format(km),
    error: (error: unknown): string => {
      if (!(error instanceof WikidataError)) return t.unexpectedError;
      const text = t.errors[error.kind];
      return error.retryAfterSeconds === null ? text : `${text} ${t.retryIn(error.retryAfterSeconds)}`;
    },
  };
}
