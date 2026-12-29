import { isItemId } from "wikibase-sdk";
import { WIKIDATA_API } from "../config";
import type { Lang, Qid } from "../domain/types";
import { request, WikidataError, withRateLimit } from "./client";

/** The query service has no text index, so Wikidata's own search finds the entries first. */
async function call<T extends object>(params: Record<string, string>): Promise<T> {
  // "origin=*" allows anonymous requests from any website.
  const query = new URLSearchParams({ format: "json", formatversion: "2", origin: "*", ...params });
  const body = await withRateLimit(WIKIDATA_API, () => request(`${WIKIDATA_API}?${query}`));
  let answer: T & { error?: unknown };
  try {
    answer = JSON.parse(body) as T & { error?: unknown };
  } catch {
    throw new WikidataError("server");
  }
  // Errors arrive with status 200.
  if (answer.error) throw new WikidataError("server");
  return answer;
}

const itemIds = (ids: string[]): Qid[] => ids.filter((id) => isItemId(id));

/** Full text search among the entries that are an instance of one of the classes, best match first. */
export async function fullText(text: string, classes: readonly Qid[], limit: number): Promise<Qid[]> {
  const { query } = await call<{ query?: { search?: { title: string }[] } }>({
    action: "query", list: "search", srprop: "", srlimit: String(limit),
    srsearch: `${text} haswbstatement:${classes.map((id) => `P31=${id}`).join("|")}`,
  });
  return itemIds(query?.search?.map(({ title }) => title) ?? []);
}

/** Entries of any kind whose name or alias begins with the text. */
export async function entitySearch(text: string, lang: Lang, limit = 20): Promise<Qid[]> {
  const { search } = await call<{ search?: { id: string }[] }>({
    action: "wbsearchentities", type: "item", search: text, language: lang, uselang: lang, limit: String(limit),
  });
  return itemIds(search?.map(({ id }) => id) ?? []);
}
