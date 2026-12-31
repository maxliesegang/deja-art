import { LANGUAGES, type Labels, type Lang } from "./types";

/**
 * Best name for a language: the language itself, then "mul" (Wikidata's default
 * for all languages), then English, then the other interface languages, then anything at all.
 */
export function pickLabel(labels: Labels, lang: Lang): string | null {
  for (const code of [lang, "mul", "en", ...LANGUAGES]) {
    const label = labels[code];
    if (label) return label;
  }
  return Object.values(labels).find(Boolean) ?? null;
}
