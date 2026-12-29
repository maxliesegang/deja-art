import { COMMONS_API, PICTURE_ORIGINS } from "../config";
import type { Picture } from "../domain/types";
import { request, WikidataError } from "./client";

/** The API takes at most this many files at once. */
export const MAX_FILES = 50;
/** Sizes Commons keeps ready. */
export type PictureWidth = 500 | 960;
const MAX_AUTHOR_LENGTH = 120;

interface Answer {
  query?: {
    normalized?: { from: string; to: string }[];
    redirects?: { from: string; to: string }[];
    pages?: {
      title: string;
      imageinfo?: {
        thumburl?: string;
        thumbwidth?: number;
        thumbheight?: number;
        descriptionurl?: string;
        extmetadata?: Record<string, { value?: unknown } | undefined>;
      }[];
    }[];
  };
}

/** Commons returns authors as HTML. A parsed document runs no scripts and loads nothing. */
function plainText(html: string): string {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  for (const element of body.querySelectorAll<HTMLElement>("style, script, [style]")) {
    if (element.matches("style, script") || element.style.display === "none") element.remove();
  }
  return body.textContent ?? "";
}

const webUrl = (value: string) => {
  const url = value.startsWith("//") ? `https:${value}` : value;
  return /^https?:\/\//i.test(url) && URL.canParse(url) ? url : null;
};

/** Pictures by file name. Files without a stated free licence are left out. */
export function parsePictures(answer: Answer, files: string[], toText = plainText): Map<string, Picture> {
  const { normalized = [], redirects = [], pages = [] } = answer.query ?? {};
  const byTitle = new Map(pages.map((page) => [page.title, page]));
  const follow = (title: string, steps: { from: string; to: string }[]) =>
    steps.find(({ from }) => from === title)?.to ?? title;
  const result = new Map<string, Picture>();
  for (const file of files) {
    const info = byTitle.get(follow(follow(`File:${file}`, normalized), redirects))?.imageinfo?.[0];
    const text = (key: string) => {
      const value = info?.extmetadata?.[key]?.value;
      return typeof value === "string" ? toText(value).replace(/\s+/g, " ").trim() : "";
    };
    const license = text("LicenseShortName");
    const { thumburl, thumbwidth, thumbheight, descriptionurl } = info ?? {};
    if (!thumburl || !thumbwidth || !thumbheight || !descriptionurl || !license) continue;
    if (/^(true|1|yes)$/i.test(text("NonFree"))) continue;
    if (!URL.canParse(thumburl) || !PICTURE_ORIGINS.includes(new URL(thumburl).origin)) continue;
    const page = webUrl(descriptionurl);
    if (!page) continue;
    // Some authors ask for a certain wording.
    const author = text("Attribution") || text("Artist");
    result.set(file, {
      url: thumburl, width: thumbwidth, height: thumbheight, page, license,
      licenseUrl: webUrl(text("LicenseUrl")),
      author: author.length > MAX_AUTHOR_LENGTH ? `${author.slice(0, MAX_AUTHOR_LENGTH).trimEnd()}…` : author || null,
    });
  }
  return result;
}

/** For at most MAX_FILES files. */
export async function fetchPictures(files: string[], width: PictureWidth): Promise<Map<string, Picture>> {
  if (files.length === 0) return new Map();
  // File names can be long, so they travel in the body. "origin" has to be in the address.
  const body = await request(`${COMMONS_API}?origin=*`, {
    method: "POST",
    body: new URLSearchParams({
      action: "query", format: "json", formatversion: "2", redirects: "1",
      prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: String(width),
      iiextmetadatafilter: "LicenseShortName|LicenseUrl|Artist|Attribution|NonFree",
      titles: files.map((file) => `File:${file}`).join("|"),
    }),
  });
  let answer: Answer;
  try {
    answer = JSON.parse(body) as Answer;
  } catch {
    throw new WikidataError("server");
  }
  // Errors arrive with status 200.
  if (!answer.query) throw new WikidataError("server");
  return parsePictures(answer, files);
}
