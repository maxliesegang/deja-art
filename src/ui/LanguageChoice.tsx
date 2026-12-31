import { CheckIcon, TranslateIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "react-aria-components";
import { LANGUAGES, type Lang } from "../domain/types";
import { messages } from "../i18n";
import { Sheet } from "./components";
import { useApp } from "./context";
import { deviceLanguage } from "./settings";

/** By their own names, and in the same order whatever the current language is. */
const SORTED = [...LANGUAGES].sort((a, b) =>
  messages[a].languageName.localeCompare(messages[b].languageName, "en"));

/**
 * Shows the current language and opens the list. The symbol and the languages' own names
 * help those who cannot read the current one.
 */
export function LanguageChoice({ className }: { className: string }) {
  const { t, settings, update } = useApp();
  const [open, setOpen] = useState(false);
  const device = deviceLanguage();
  /** Null stands for the device's language. */
  const option = (code: Lang | null) => {
    const selected = code === settings.chosenLang;
    return (
      <li key={code ?? "device"}>
        <Button
          className="row" autoFocus={selected} aria-current={selected ? "true" : undefined}
          onPress={() => { update({ lang: code }); setOpen(false); }}
        >
          {code ? <span className="row-title" lang={code}>{messages[code].languageName}</span> : (
            <span className="row-text">
              <span className="row-title">{t.more.deviceLanguage}</span>
              <span className="muted" lang={device}>{messages[device].languageName}</span>
            </span>
          )}
          {selected && <CheckIcon className="check" size={22} weight="bold" aria-hidden="true" />}
        </Button>
      </li>
    );
  };
  return (
    <>
      <Button
        className={className} aria-haspopup="dialog" aria-label={`${t.more.language}: ${t.languageName}`}
        onPress={() => setOpen(true)}
      >
        <TranslateIcon size={22} aria-hidden="true" /> {t.languageName}
      </Button>
      <Sheet title={t.more.language} isOpen={open} onClose={() => setOpen(false)}>
        {/* Buttons, not radio buttons: with those, arrow keys would switch the whole page at every step. */}
        <ul className="rows">{[null, ...SORTED].map(option)}</ul>
      </Sheet>
    </>
  );
}
