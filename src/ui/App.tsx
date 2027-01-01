import { CompassIcon, DotsThreeCircleIcon, HouseIcon, TicketIcon } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { I18nProvider } from "react-aria-components";
import { APP_NAME } from "../config";
import { directionOf } from "../domain/locale";
import { messages } from "../i18n";
import { syncVisited } from "../services/sync";
import { loadLibrary } from "../storage/db";
import { ArtistPage } from "./ArtistPage";
import { AppContext } from "./context";
import { DiscoverPage } from "./DiscoverPage";
import { ExhibitionPage } from "./ExhibitionPage";
import { ExhibitionsPage } from "./ExhibitionsPage";
import { HistoryPage } from "./HistoryPage";
import { HomePage } from "./HomePage";
import { useLive, useOnline } from "./hooks";
import { MorePage } from "./MorePage";
import { useNearby } from "./nearby";
import { NearbyPage } from "./NearbyPage";
import { PlacePage } from "./PlacePage";
import { parseRoute, paths, takeFollowed, useHash } from "./router";
import { useSettings } from "./settings";
import { WorkPage } from "./WorkPage";

/** Scroll position per page, restored on "back" but not when following a link. */
const scrollPositions = new Map<string, number>();
/** Saved data takes a moment to appear; after that, the page has become shorter. */
const RESTORE_WITHIN_MS = 3000;
const TAKES_OVER = ["wheel", "touchstart", "pointerdown", "keydown"];

/** Scrolls back as soon as the page is long enough again, unless the user moves first. */
function restoreScroll(page: HTMLElement, position: number, onEnd: () => void): () => void {
  const stop = () => {
    observer.disconnect();
    clearTimeout(timer);
    TAKES_OVER.forEach((type) => removeEventListener(type, stop));
    onEnd();
  };
  const attempt = () => {
    scrollTo(0, position);
    if (Math.abs(scrollY - position) <= 1) stop();
  };
  const observer = new ResizeObserver(attempt);
  const timer = setTimeout(stop, RESTORE_WITHIN_MS);
  TAKES_OVER.forEach((type) => addEventListener(type, stop, { passive: true }));
  observer.observe(page);
  attempt();
  return stop;
}

export function App() {
  const [settings, update] = useSettings();
  const library = useLive(loadLibrary, "library");
  const online = useOnline();
  const nearby = useNearby();
  const hash = useHash();
  const route = parseRoute(hash);
  const t = messages[settings.lang];
  const [asked, setAsked] = useState<{ query: string } | null>(null);
  const main = useRef<HTMLElement>(null);
  const previous = useRef(hash);
  const restoring = useRef(false);

  useEffect(() => {
    if (online) syncVisited().catch(() => undefined);
  }, [online]);

  useLayoutEffect(() => {
    document.documentElement.lang = settings.lang;
    document.documentElement.dir = directionOf(settings.lang);
  }, [settings.lang]);

  useEffect(() => {
    const remember = () => {
      if (!restoring.current) scrollPositions.set(previous.current, scrollY);
    };
    addEventListener("scroll", remember, { passive: true });
    return () => removeEventListener("scroll", remember);
  }, []);

  useLayoutEffect(() => {
    if (previous.current === hash) return;
    previous.current = hash;
    const followed = takeFollowed();
    const position = followed ? 0 : (scrollPositions.get(hash) ?? 0);
    // Screen readers continue at the new page's heading.
    main.current?.querySelector<HTMLElement>(":scope > :not([hidden]) h1")?.focus({ preventScroll: true });
    if (followed?.focus === "search") {
      main.current?.querySelector<HTMLElement>(":scope > :not([hidden]) .search input")?.focus({ preventScroll: true });
    }
    if (position === 0 || !main.current) {
      scrollTo(0, 0);
      // Below all visits, where nobody would look for it.
      if (followed?.focus === "backup") main.current?.querySelector<HTMLElement>("[data-backup]")?.focus();
      return;
    }
    restoring.current = true;
    return restoreScroll(main.current, position, () => { restoring.current = false; });
  }, [hash]);

  const tabs = [
    { page: "home", href: paths.home, label: t.nav.home, Icon: HouseIcon },
    { page: "discover", href: paths.discover, label: t.nav.discover, Icon: CompassIcon },
    { page: "history", href: paths.history, label: t.nav.visits, Icon: TicketIcon },
    { page: "more", href: paths.more, label: t.nav.more, Icon: DotsThreeCircleIcon },
  ];
  // Pages below keep the tab they were opened from.
  const lastTab = useRef("home");
  if (tabs.some(({ page }) => page === route.page)) lastTab.current = route.page;
  const activeTab = lastTab.current;
  // Back to where adding visits began, which now shows them or can search them.
  const collected = tabs.find(({ page }) => page === activeTab)?.href ?? paths.home;
  const collectOpened = useRef(false);
  if (route.page === "collect") collectOpened.current = true;
  // The other pages name the window after their heading, see PageHead.
  useEffect(() => {
    if (route.page === "home") document.title = `${t.nav.home} · ${APP_NAME}`;
  }, [route.page, t]);

  // On phones the bar above the page takes the colour of the page's head, which also changes with a visit.
  useEffect(() => {
    const head = [...document.querySelectorAll<HTMLElement>(".head")].find((item) => item.offsetParent);
    if (!head) return;
    const { backgroundColor } = getComputedStyle(head);
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = backgroundColor;
    // Grey differs between light and dark, and has to follow a change while the app is open.
    document.body.style.setProperty("--top", head.classList.contains("neutral") ? "var(--panel)" : backgroundColor);
  });

  return (
    <I18nProvider locale={settings.lang}>
      <AppContext value={{ settings, update, library, online, nearby }}>
        <nav className="tabs" aria-label={t.nav.label}>
          {tabs.map(({ page, href, label, Icon }) => (
            <a key={page} href={href} aria-current={hash === href || (route.page === page && page === "home") ? "page" : activeTab === page ? "true" : undefined}>
              <Icon size={26} weight={activeTab === page ? "bold" : "regular"} aria-hidden="true" />
              {label}
            </a>
          ))}
        </nav>
        {!online && <p className="offline" role="status">{t.common.offline}</p>}
        <main ref={main}>
          {/* These stay mounted, so input and results survive a look at an exhibition. */}
          <div hidden={route.page !== "home"}><HomePage onFindExhibition={(query) => setAsked({ query })} /></div>
          <div hidden={route.page !== "exhibitions"}><ExhibitionsPage asked={asked} /></div>
          <div hidden={route.page !== "discover"}><DiscoverPage active={route.page === "discover"} list={route.page === "discover" ? route.list : null} /></div>
          {collectOpened.current && (
            <div hidden={route.page !== "collect" || route.place !== null}><ExhibitionsPage collect={collected} /></div>
          )}
          {route.page === "collect" && route.place && (
            <div key={`collect ${route.place.id}`}><PlacePage {...route.place} collect={collected} /></div>
          )}
          {route.page === "nearby" && <div><NearbyPage /></div>}
          {route.page === "exhibition" && <div key={route.id}><ExhibitionPage id={route.id} /></div>}
          {route.page === "place" && (
            <div key={route.kind + route.id}><PlacePage kind={route.kind} id={route.id} /></div>
          )}
          {route.page === "artist" && (
            <div key={route.id + route.exhibitions}><ArtistPage id={route.id} complete={route.exhibitions} /></div>
          )}
          {route.page === "work" && <div key={route.id}><WorkPage id={route.id} /></div>}
          {route.page === "history" && <div><HistoryPage /></div>}
          {route.page === "more" && <div><MorePage /></div>}
        </main>
      </AppContext>
    </I18nProvider>
  );
}
