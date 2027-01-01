import { useCallback, useEffect, useState } from "react";
import type { Position } from "../domain/geo";
import { LANGUAGES, type Lang, type Qid } from "../domain/types";
import { detectLanguage } from "../i18n";

export interface Settings {
  /** Null while the app follows the device. */
  chosenLang: Lang | null;
  /** The language in use. */
  lang: Lang;
  installHintDismissed: boolean;
  exportHintDismissed: boolean;
  /** Null until asked. */
  rememberLocation: boolean | null;
  /** Rounded, see `roundForStorage`. Never sent anywhere. */
  location: Position | null;
  /** Recommendations to see later, the latest last. Says nothing about taste. */
  pushedBack: Qid[];
}

/** What can be changed, and is stored. */
export type SettingsChange = Partial<Omit<Settings, "chosenLang" | "lang">> & { lang?: Lang | null };

const KEY = "settings";

export const deviceLanguage = (): Lang => detectLanguage(navigator.languages);

function load(): Settings {
  const defaults: Settings = {
    chosenLang: null,
    lang: deviceLanguage(),
    installHintDismissed: false,
    exportHintDismissed: false,
    rememberLocation: null,
    location: null,
    pushedBack: [],
  };
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as SettingsChange;
    const chosenLang = LANGUAGES.find((lang) => lang === stored.lang) ?? null;
    return { ...defaults, ...stored, chosenLang, lang: chosenLang ?? defaults.lang };
  } catch {
    return defaults;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState(load);
  const update = useCallback(({ lang, ...change }: SettingsChange) => {
    setSettings((current) => {
      // Only explicit choices are stored, so the language keeps following the device until then.
      try {
        const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as SettingsChange;
        localStorage.setItem(KEY, JSON.stringify({ ...stored, ...change, ...(lang === undefined ? {} : { lang }) }));
      } catch {
        // Private mode without storage: the choice lasts until the app is closed.
      }
      return {
        ...current, ...change,
        ...(lang === undefined ? {} : { chosenLang: lang, lang: lang ?? deviceLanguage() }),
      };
    });
  }, []);
  // The device's language can change while the app is open.
  useEffect(() => {
    const follow = () => setSettings((current) => (current.chosenLang ? current : { ...current, lang: deviceLanguage() }));
    addEventListener("languagechange", follow);
    return () => removeEventListener("languagechange", follow);
  }, []);
  return [settings, update] as const;
}
