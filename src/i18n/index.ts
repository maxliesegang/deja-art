import { LANGUAGES, type Lang } from "../domain/types";
import { ar } from "./ar";
import { de, type Messages } from "./de";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { it } from "./it";
import { lt } from "./lt";
import { pl } from "./pl";
import { ru } from "./ru";
import { tr } from "./tr";
import { uk } from "./uk";

export type { Messages };
export const messages: Record<Lang, Messages> = { de, en, fr, it, es, pl, lt, uk, ru, tr, ar };

export function detectLanguage(preferred: readonly string[]): Lang {
  for (const tag of preferred) {
    const match = LANGUAGES.find((lang) => tag.toLowerCase().split("-")[0] === lang);
    if (match) return match;
  }
  return "en";
}
