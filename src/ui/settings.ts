import { useCallback, useState } from "react";
import { LANGUAGES, type Lang } from "../domain/types";
import { detectLanguage } from "../i18n";

export interface Settings {
  lang: Lang;
  installHintDismissed: boolean;
  exportHintDismissed: boolean;
}

const KEY = "settings";

function load(): Settings {
  const defaults: Settings = {
    lang: detectLanguage(navigator.languages),
    installHintDismissed: false,
    exportHintDismissed: false,
  };
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    const result = { ...defaults, ...stored };
    if (!LANGUAGES.includes(result.lang)) result.lang = defaults.lang;
    return result;
  } catch {
    return defaults;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState(load);
  const update = useCallback((change: Partial<Settings>) => {
    setSettings((current) => {
      // Only explicit choices are stored, so the language keeps following the device until then.
      try {
        const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
        localStorage.setItem(KEY, JSON.stringify({ ...stored, ...change }));
      } catch {
        // Private mode without storage: the choice lasts until the app is closed.
      }
      return { ...current, ...change };
    });
  }, []);
  return [settings, update] as const;
}
