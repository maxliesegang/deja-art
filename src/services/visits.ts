import { pickLabel } from "../domain/labels";
import type { ExhibitionBase, Lang, Visit } from "../domain/types";
import { db, saveBases } from "../storage/db";
import { requestPersistentStorage } from "./device";
import { refreshExhibition, syncVisitedSoon } from "./sync";

type VisitInput = Pick<Visit, "date" | "venueId">;

/** Returns the new visit's id. With `several`, details are loaded together once no more visits follow. */
export async function addVisit(
  exhibition: ExhibitionBase, input: VisitInput, lang: Lang, { several = false } = {},
): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const venue = exhibition.venues.find(({ id }) => id === input.venueId);
  // The names are kept with the visit, so the history stays readable even without the cache.
  await db.visits.add({
    id,
    exhibitionId: exhibition.id,
    ...input,
    titleSnapshot: pickLabel(exhibition.labels, lang) ?? exhibition.id,
    venueSnapshot: venue ? pickLabel(venue.labels, lang) : null,
    createdAt: now,
    updatedAt: now,
  });
  void requestPersistentStorage();
  const cached = await db.exhibitions.get(exhibition.id);
  if (!cached) await saveBases([exhibition]);
  if (several) syncVisitedSoon();
  else if (!cached?.detailsFetchedAt) {
    // If this fails, the next start or reconnect tries again.
    refreshExhibition(exhibition.id).catch(() => undefined);
  }
  return id;
}

export async function updateVisit(visit: Visit, input: VisitInput, lang: Lang): Promise<void> {
  const change: Partial<Visit> = { ...input, updatedAt: new Date().toISOString() };
  if (input.venueId !== visit.venueId) {
    const exhibition = await db.exhibitions.get(visit.exhibitionId);
    const venue = exhibition?.venues.find(({ id }) => id === input.venueId);
    change.venueSnapshot = venue ? pickLabel(venue.labels, lang) : null;
  }
  await db.visits.update(visit.id, change);
}

export const deleteVisit = (id: string) => db.visits.delete(id);
