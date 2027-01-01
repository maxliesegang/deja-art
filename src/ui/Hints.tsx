import { Button } from "react-aria-components";
import { useSyncExternalStore } from "react";
import { useApp } from "./context";
import { paths } from "./router";

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
}

let installEvent: InstallEvent | null = null;
const listeners = new Set<() => void>();
const setInstallEvent = (event: InstallEvent | null) => {
  installEvent = event;
  listeners.forEach((notify) => notify());
};
// Registered on load, because browsers fire this once and early.
addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  setInstallEvent(event as InstallEvent);
});
addEventListener("appinstalled", () => setInstallEvent(null));

export const isInstalled = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

export function InstallInfo() {
  const { t } = useApp();
  const event = useSyncExternalStore(
    (notify) => { listeners.add(notify); return () => listeners.delete(notify); },
    () => installEvent,
  );
  return (
    <>
      <p>{t.hints.install}</p>
      {event ? (
        <Button className="button small" onPress={() => { void event.prompt(); setInstallEvent(null); }}>
          {t.hints.installButton}
        </Button>
      ) : (
        <p>{isIos() ? t.hints.installIos : t.hints.installOther}</p>
      )}
    </>
  );
}

const VISITS_BEFORE_EXPORT_HINT = 3;

/** At most one hint at a time, each shown until dismissed once. */
export function Hints() {
  const { t, settings, update, library } = useApp();
  if (!library) return null;
  if (!settings.installHintDismissed && !isInstalled()) {
    return (
      <aside className="hint">
        <h2>{t.hints.installTitle}</h2>
        <InstallInfo />
        <Button className="button small quiet" onPress={() => update({ installHintDismissed: true })}>
          {t.hints.dismiss}
        </Button>
      </aside>
    );
  }
  if (!settings.exportHintDismissed && library.visits.length >= VISITS_BEFORE_EXPORT_HINT) {
    return (
      <aside className="hint">
        <h2>{t.hints.exportTitle}</h2>
        <p>{t.hints.export}</p>
        <div className="actions">
          <a className="button small" href={paths.history} data-focus="backup" onClick={() => update({ exportHintDismissed: true })}>
            {t.hints.exportButton}
          </a>
          <Button className="button small quiet" onPress={() => update({ exportHintDismissed: true })}>
            {t.hints.dismiss}
          </Button>
        </div>
      </aside>
    );
  }
  return null;
}
