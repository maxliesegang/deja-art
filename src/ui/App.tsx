import {
  ClockCounterClockwiseIcon, DotsThreeCircleIcon, FrameCornersIcon, MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { I18nProvider } from "react-aria-components";
import { APP_NAME } from "../config";
import { messages } from "../i18n";
import { syncVisited } from "../services/sync";
import { loadLibrary } from "../storage/db";
import { ArtistPage } from "./ArtistPage";
import { AppContext } from "./context";
import { ExhibitionPage } from "./ExhibitionPage";
import { ExhibitionsPage } from "./ExhibitionsPage";
import { HistoryPage } from "./HistoryPage";
import { useLive, useOnline } from "./hooks";
import { MorePage } from "./MorePage";
import { PlacePage } from "./PlacePage";
import { parseRoute, paths, useHash } from "./router";
import { SearchPage } from "./SearchPage";
import { useSettings } from "./settings";

/** Scroll position per page, restored on "back" but not when following a link. */
const scrollPositions = new Map<string, number>();
let followedLink = false;
addEventListener("click", (event) => {
  if (event.target instanceof Element && event.target.closest('a[href^="#"]')) followedLink = true;
}, true);

export function App() {
  const [settings, update] = useSettings();
  const library = useLive(loadLibrary, "library");
  const online = useOnline();
  const hash = useHash();
  const route = parseRoute(hash);
  const t = messages[settings.lang];
  const main = useRef<HTMLElement>(null);
  const previous = useRef(hash);

  useEffect(() => {
    if (online) syncVisited().catch(() => undefined);
  }, [online]);

  useEffect(() => {
    document.documentElement.lang = settings.lang;
  }, [settings.lang]);

  useEffect(() => {
    const remember = () => scrollPositions.set(previous.current, scrollY);
    addEventListener("scroll", remember, { passive: true });
    return () => removeEventListener("scroll", remember);
  }, []);

  useLayoutEffect(() => {
    if (previous.current === hash) return;
    previous.current = hash;
    const position = followedLink ? 0 : (scrollPositions.get(hash) ?? 0);
    followedLink = false;
    // Screen readers continue at the new page's heading.
    main.current?.querySelector<HTMLElement>(":scope > :not([hidden]) h1")?.focus({ preventScroll: true });
    scrollTo(0, position);
  }, [hash]);

  const tabs = [
    { page: "search", href: paths.search, label: t.nav.search, Icon: MagnifyingGlassIcon },
    { page: "exhibitions", href: paths.exhibitions, label: t.nav.exhibitions, Icon: FrameCornersIcon },
    { page: "history", href: paths.history, label: t.nav.history, Icon: ClockCounterClockwiseIcon },
    { page: "more", href: paths.more, label: t.nav.more, Icon: DotsThreeCircleIcon },
  ];
  const activeTab = ["exhibition", "place", "artist"].includes(route.page) ? "exhibitions" : route.page;
  const activeLabel = tabs.find(({ page }) => page === activeTab)?.label;
  useEffect(() => {
    document.title = `${activeLabel} · ${APP_NAME}`;
  }, [activeLabel]);

  // On phones the bar above the page takes the colour of the page's head.
  useEffect(() => {
    const head = [...document.querySelectorAll<HTMLElement>(".head")].find((item) => item.offsetParent);
    if (head) document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = getComputedStyle(head).backgroundColor;
  }, [hash]);

  return (
    <I18nProvider locale={settings.lang}>
      <AppContext value={{ settings, update, library, online }}>
        <nav className="tabs" aria-label={t.nav.label}>
          {tabs.map(({ page, href, label, Icon }) => (
            <a key={page} href={href} aria-current={activeTab === page ? "page" : undefined}>
              <Icon size={26} weight={activeTab === page ? "bold" : "regular"} aria-hidden="true" />
              {label}
            </a>
          ))}
        </nav>
        {!online && <p className="offline" role="status">{t.common.offline}</p>}
        <main ref={main}>
          {/* These two stay mounted, so input and results survive a look at an exhibition. */}
          <div hidden={route.page !== "search"}><SearchPage /></div>
          <div hidden={route.page !== "exhibitions"}><ExhibitionsPage /></div>
          {route.page === "exhibition" && <div key={route.id}><ExhibitionPage id={route.id} /></div>}
          {route.page === "place" && (
            <div key={route.kind + route.id}><PlacePage kind={route.kind} id={route.id} /></div>
          )}
          {route.page === "artist" && <div key={route.id}><ArtistPage id={route.id} /></div>}
          {route.page === "history" && <div><HistoryPage /></div>}
          {route.page === "more" && <div><MorePage /></div>}
        </main>
      </AppContext>
    </I18nProvider>
  );
}
