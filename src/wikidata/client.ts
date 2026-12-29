import type { SparqlResults } from "wikibase-sdk";
import { SPARQL_ENDPOINT } from "../config";

export type WikidataErrorKind = "offline" | "network" | "timeout" | "rate-limited" | "server";

export class WikidataError extends Error {
  constructor(
    readonly kind: WikidataErrorKind,
    /** For "rate-limited": seconds until it makes sense to try again. */
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(`Wikidata request failed: ${kind}`);
    this.name = "WikidataError";
  }
}

export type Row = Partial<SparqlResults["results"]["bindings"][number]>;

const TIMEOUT_MS = 60_000;
/** Longer URLs are rejected, and without CORS headers that looks like a network failure. */
const MAX_URL_LENGTH = 2000;
const MAX_CONCURRENT = 3;
const DEFAULT_RETRY_SECONDS = 60;
/** Short pauses are waited out, longer ones are reported to the user. */
const MAX_SILENT_WAIT_SECONDS = 10;

let active = 0;
const waiting: (() => void)[] = [];
/** Per service, because each has its own limits. */
const blockedUntil = new Map<string, number>();

async function withSlot<T>(task: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiting.push(resolve));
  else active++;
  try {
    return await task();
  } finally {
    // Hand the slot over directly, or free it.
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

export function parseRetryAfter(header: string | null, now: number): number {
  if (!header) return DEFAULT_RETRY_SECONDS;
  const seconds = /^\d+$/.test(header.trim()) ? Number(header) : (Date.parse(header) - now) / 1000;
  return Number.isFinite(seconds) ? Math.max(1, Math.ceil(seconds)) : DEFAULT_RETRY_SECONDS;
}

/** Fetches a text and turns every way of failing into a WikidataError. */
export async function request(url: string, init: RequestInit = {}): Promise<string> {
  let response: Response;
  let body: string;
  try {
    response = await fetch(url, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    body = await response.text();
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") throw new WikidataError("timeout");
    throw new WikidataError(globalThis.navigator?.onLine === false ? "offline" : "network");
  }
  if (response.status === 429) {
    throw new WikidataError("rate-limited", parseRetryAfter(response.headers.get("Retry-After"), Date.now()));
  }
  if (!response.ok) throw new WikidataError("server");
  return body;
}

async function send(query: string): Promise<Row[]> {
  // The SDK is tied to the old endpoint, and its client neither times out nor exposes Retry-After.
  const url = `${SPARQL_ENDPOINT}?${new URLSearchParams({ query })}`;
  const post = url.length > MAX_URL_LENGTH;
  const body = await request(post ? SPARQL_ENDPOINT : url, {
    ...(post ? { method: "POST", body: new URLSearchParams({ query }) } : {}),
    headers: { Accept: "application/sparql-results+json" },
  });
  try {
    return (JSON.parse(body) as SparqlResults).results.bindings;
  } catch {
    // An answer cut off midway still has status 200.
    throw new WikidataError("server");
  }
}

/** Limits parallel requests, waits out short pauses and tries once more. */
export function withRateLimit<T>(service: string, task: () => Promise<T>): Promise<T> {
  return withSlot(async () => {
    for (let attempt = 0; ; attempt++) {
      const pause = Math.ceil(((blockedUntil.get(service) ?? 0) - Date.now()) / 1000);
      if (pause > MAX_SILENT_WAIT_SECONDS) throw new WikidataError("rate-limited", pause);
      if (pause > 0) await new Promise((resolve) => setTimeout(resolve, pause * 1000));
      try {
        return await task();
      } catch (error) {
        if (!(error instanceof WikidataError) || error.kind !== "rate-limited") throw error;
        blockedUntil.set(service, Date.now() + (error.retryAfterSeconds ?? DEFAULT_RETRY_SECONDS) * 1000);
        if (attempt > 0) throw error;
      }
    }
  });
}

export const sparql = (query: string): Promise<Row[]> => withRateLimit(SPARQL_ENDPOINT, () => send(query));

/** For tests. */
export function resetRateLimit() {
  blockedUntil.clear();
}
