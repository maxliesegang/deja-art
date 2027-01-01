import { useSyncExternalStore } from "react";
import { isValidQid } from "../domain/backup";
import type { PlaceKind, Qid } from "../domain/types";

/** The complete lists behind the sections of "Discover". */
export const DISCOVER_LISTS = ["matches", "nearby", "all"] as const;
export type DiscoverList = (typeof DISCOVER_LISTS)[number];

/** Hash routes, so reloading a subpage works on any plain web host. */
export type Route =
  | { page: "home" }
  | { page: "exhibitions" }
  | { page: "nearby" }
  /** Adding several earlier visits at once; with a place, its exhibitions to choose from. */
  | { page: "collect"; place: { kind: PlaceKind; id: Qid } | null }
  | { page: "discover"; list: DiscoverList | null }
  | { page: "exhibition"; id: Qid }
  | { page: "place"; kind: PlaceKind; id: Qid }
  /** With `exhibitions`, the complete list of them. */
  | { page: "artist"; id: Qid; exhibitions: boolean }
  | { page: "work"; id: Qid }
  | { page: "history" }
  | { page: "more" };

export const paths = {
  home: "#/",
  exhibitions: "#/exhibitions",
  nearby: "#/nearby",
  collect: "#/collect",
  collectAt: (kind: PlaceKind, id: Qid) => `#/collect/${kind === "city" ? "cities" : "museums"}/${id}`,
  discover: "#/discover",
  discoverList: (list: DiscoverList) => `#/discover/${list}`,
  exhibition: (id: Qid) => `#/exhibitions/${id}`,
  place: (kind: PlaceKind, id: Qid) => `#/${kind === "city" ? "cities" : "museums"}/${id}`,
  artist: (id: Qid) => `#/artists/${id}`,
  artistExhibitions: (id: Qid) => `#/artists/${id}/exhibitions`,
  work: (id: Qid) => `#/works/${id}`,
  history: "#/history",
  more: "#/more",
};

export function parseRoute(hash: string): Route {
  const [first, second, third] = hash.replace(/^#\/?/, "").split("/");
  if (first === "exhibitions") {
    return isValidQid(second) ? { page: "exhibition", id: second } : { page: "exhibitions" };
  }
  if (first === "artists") {
    return isValidQid(second) ? { page: "artist", id: second, exhibitions: third === "exhibitions" } : { page: "exhibitions" };
  }
  if (first === "works") {
    return isValidQid(second) ? { page: "work", id: second } : { page: "exhibitions" };
  }
  if (first === "cities" || first === "museums") {
    return isValidQid(second)
      ? { page: "place", kind: first === "cities" ? "city" : "museum", id: second }
      : { page: "exhibitions" };
  }
  if (first === "collect") {
    const kind = second === "cities" ? "city" : second === "museums" ? "museum" : null;
    return { page: first, place: kind && isValidQid(third) ? { kind, id: third } : null };
  }
  if (first === "discover") return { page: first, list: DISCOVER_LISTS.find((list) => list === second) ?? null };
  if (first === "nearby" || first === "history" || first === "more") return { page: first };
  return { page: "home" };
}

const subscribe = (notify: () => void) => {
  addEventListener("hashchange", notify);
  return () => removeEventListener("hashchange", notify);
};

export const useHash = () => useSyncExternalStore(subscribe, () => location.hash);

/** What led to the current page; null for "back" and "forward". */
let followed: { focus?: string } | null = null;
addEventListener("click", (event) => {
  const link = event.target instanceof Element && event.target.closest<HTMLElement>('a[href^="#"]');
  if (link) followed = { focus: link.dataset.focus };
}, true);

export function navigate(href: string) {
  followed = {};
  location.hash = href;
}

export function takeFollowed() {
  const result = followed;
  followed = null;
  return result;
}
