import { useSyncExternalStore } from "react";
import { isValidQid } from "../domain/backup";
import type { PlaceKind, Qid } from "../domain/types";

/** Hash routes, so reloading a subpage works on any plain web host. */
export type Route =
  | { page: "home" }
  | { page: "exhibitions" }
  | { page: "nearby" }
  | { page: "discover" }
  | { page: "exhibition"; id: Qid }
  | { page: "place"; kind: PlaceKind; id: Qid }
  | { page: "artist"; id: Qid }
  | { page: "work"; id: Qid }
  | { page: "history" }
  | { page: "more" };

export const paths = {
  home: "#/",
  exhibitions: "#/exhibitions",
  nearby: "#/nearby",
  discover: "#/discover",
  exhibition: (id: Qid) => `#/exhibitions/${id}`,
  place: (kind: PlaceKind, id: Qid) => `#/${kind === "city" ? "cities" : "museums"}/${id}`,
  artist: (id: Qid) => `#/artists/${id}`,
  work: (id: Qid) => `#/works/${id}`,
  history: "#/history",
  more: "#/more",
};

export function parseRoute(hash: string): Route {
  const [first, second] = hash.replace(/^#\/?/, "").split("/");
  if (first === "exhibitions") {
    return isValidQid(second) ? { page: "exhibition", id: second } : { page: "exhibitions" };
  }
  if (first === "artists") {
    return isValidQid(second) ? { page: "artist", id: second } : { page: "exhibitions" };
  }
  if (first === "works") {
    return isValidQid(second) ? { page: "work", id: second } : { page: "exhibitions" };
  }
  if (first === "cities" || first === "museums") {
    return isValidQid(second)
      ? { page: "place", kind: first === "cities" ? "city" : "museum", id: second }
      : { page: "exhibitions" };
  }
  if (first === "nearby" || first === "discover" || first === "history" || first === "more") return { page: first };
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
