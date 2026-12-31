import type { Lang } from "./types";

/** For `Intl`. Arabic texts here use the digits 0–9 throughout, so dates and numbers do too. */
export const localeOf = (lang: Lang): string => (lang === "ar" ? "ar-u-nu-latn" : lang);

export const directionOf = (lang: Lang): "ltr" | "rtl" => (lang === "ar" ? "rtl" : "ltr");

/** Keeps the punctuation of, say, a German title in place within right-to-left text. */
export const isolate = (text: string, lang: Lang): string =>
  directionOf(lang) === "rtl" ? `\u2068${text}\u2069` : text;
