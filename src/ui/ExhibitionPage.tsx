import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "react-aria-components";
import { usefulDescription } from "../domain/description";
import { findOverlap } from "../domain/overlap";
import { sortVisits } from "../domain/sightings";
import type { Qid, Visit } from "../domain/types";
import { needsDetails, refreshExhibition, refreshThumbnails, type RefreshResult } from "../services/sync";
import { addVisit } from "../services/visits";
import { db } from "../storage/db";
import {
  ArtistRow, EditButton, InfoLinks, Loading, MoreList, Notice, PageHead, PlaceRow, SectionTitle, SourceFoot, Sticker,
  stickerColor, WorkItem,
} from "./components";
import { useApp } from "./context";
import { SeenGroups } from "./Encounters";
import { useLive, useTask } from "./hooks";
import { paths } from "./router";
import { EditVisit, VisitDialog } from "./VisitDialog";

export function ExhibitionPage({ id }: { id: Qid }) {
  const { t, lang, format, library, online } = useApp();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Visit | null>(null);
  const [saved, setSaved] = useState(false);
  const ownVisits = useRef<HTMLElement>(null);
  const { task, start } = useTask<RefreshResult>();

  const data = useLive(async () => {
    const exhibition = await db.exhibitions.get(id);
    if (!exhibition) return null;
    const works = (await db.works.bulkGet(exhibition.workIds)).flatMap((work) => work ?? []);
    const creators = (await db.creators.bulkGet(exhibition.creatorIds)).flatMap((item) => item ?? []);
    const thumbnails = await db.thumbnails.bulkGet(works.flatMap(({ imageFile }) => imageFile ?? []));
    return {
      exhibition, works,
      pictures: new Map(thumbnails.flatMap((item) => (item ? [[item.file, item.picture] as const] : []))),
      creators: new Map(creators.map((creator) => [creator.id, creator])),
    };
  }, id);

  const refresh = () =>
    void start(async () => {
      const result = await refreshExhibition(id);
      // The entry was merged into another one: continue there.
      if (result.status === "ok" && result.id !== id) location.replace(paths.exhibition(result.id));
      return result;
    });

  const needsRefresh = data !== undefined && needsDetails(data?.exhibition);
  useEffect(() => {
    if (needsRefresh) refresh();
  }, [needsRefresh, online]);

  // Failures are ignored here; the next visit to the page tries again.
  const files = [...new Set(data?.works.flatMap(({ imageFile }) => imageFile ?? []))];
  useEffect(() => {
    if (files.length > 0 && online) refreshThumbnails(files).catch(() => undefined);
  }, [files.join("|"), data?.exhibition.detailsFetchedAt, online]);

  const overlap = useMemo(
    () => (data && library ? findOverlap(data.exhibition, library) : null),
    [data, library],
  );
  const visits = sortVisits(library?.visits.filter((visit) => visit.exhibitionId === id) ?? []);
  // The button that opened the dialog is gone after the first visit, so the focus moves to the result.
  useEffect(() => {
    if (saved) ownVisits.current?.focus({ preventScroll: true });
  }, [saved, visits.length]);
  const missing = task.state === "done" && task.value.status === "missing";
  const problem = missing ? (
    <Notice tone="error">{t.exhibition.missing}</Notice>
  ) : task.state === "failed" ? (
    <Notice tone="error" onRetry={refresh}>
      {format.error(task.error)}{data && ` ${t.savedDataStays}`}
    </Notice>
  ) : null;

  if (!data) {
    return (
      <>
        <PageHead back tone={stickerColor(id)} title={problem ? t.nav.exhibitions : undefined} />
        <div className="content">{problem ?? <Loading />}</div>
      </>
    );
  }

  const { exhibition, works, creators, pictures } = data;
  const loaded = exhibition.detailsFetchedAt !== null;
  const { extra } = exhibition;
  const description = usefulDescription(extra?.info.descriptions[lang], [exhibition, ...exhibition.venues].map(format.name));
  const facts = [
    { label: t.exhibition.subjects, items: extra?.subjects ?? [] },
    { label: t.exhibition.curators, items: extra?.curators ?? [] },
  ].filter(({ items }) => items.length > 0);
  const known = overlap ? [...overlap.works, ...overlap.creators] : [];

  return (
    <>
      <PageHead back tone={stickerColor(id)} title={format.name(exhibition)}>
        <p className="lead">
          {exhibition.venues.length ? format.names(exhibition.venues) : t.common.unknownVenue}
        </p>
        <p>{format.period(exhibition.start, exhibition.end) ?? t.common.unknownDate}</p>
        {extra && <InfoLinks info={extra.info} website={t.exhibition.website} />}
      </PageHead>

      <div className="content">
        {problem}
        <p className="visually-hidden" role="status">{saved && t.exhibition.saved}</p>
        {visits.length > 0 && (
          <section className="own-visits" ref={ownVisits} tabIndex={-1}>
            <SectionTitle>{t.exhibition.youWereHere}</SectionTitle>
            <ul className="rows">
              {visits.map((visit) => {
                const text = [format.visit(visit, library).date, exhibition.venues.length > 1 && visit.venueSnapshot]
                  .filter(Boolean).join(", ");
                return (
                  <li key={visit.id} className="visit">
                    <div className="row">
                      <Sticker id={id} date={visit.date} large />
                      <p className="row-title">{text}</p>
                    </div>
                    <EditButton label={text} onPress={() => setEditing(visit)} />
                  </li>
                );
              })}
            </ul>
            <Button className="button small" onPress={() => setDialogOpen(true)}>{t.exhibition.again}</Button>
          </section>
        )}

        {(description || facts.length > 0) && (
          <div className="about">
            {description && <p className="lead">{description}</p>}
            {facts.length > 0 && (
              <dl>
                {facts.map(({ label, items }) => (
                  <div key={label}><dt>{label}</dt><dd>{format.names(items)}</dd></div>
                ))}
              </dl>
            )}
          </div>
        )}

        {!loaded && !problem && <Loading />}
        {!loaded && problem && !missing && <p>{t.exhibition.notLoaded}</p>}

        {loaded && overlap && library && library.visits.some((visit) => visit.exhibitionId !== id) && (
          <section>
            <SectionTitle count={overlap.works.length}>{t.exhibition.known}</SectionTitle>
            {known.length === 0 ? <p>{t.exhibition.knownNone}</p> : (
              <SeenGroups items={known}>
                {(item) => "work" in item ? (
                  <WorkItem
                    key={item.work.id} work={item.work} creators={creators}
                    picture={item.work.imageFile ? pictures.get(item.work.imageFile) : null}
                  />
                ) : (
                  <li key={item.creator.id}><h3><ArtistRow artist={item.creator} /></h3></li>
                )}
              </SeenGroups>
            )}
          </section>
        )}

        {loaded && (
          <section>
            <SectionTitle count={works.length}>{t.exhibition.works}</SectionTitle>
            <p className="muted">{works.length === 0 ? t.exhibition.noWorks : t.exhibition.incomplete}</p>
            {works.length > 0 && (
              <MoreList className="items works" items={works} step={20}>
                {(work) => (
                  <WorkItem
                    key={work.id} work={work} creators={creators} collections
                    picture={work.imageFile ? pictures.get(work.imageFile) : null}
                  />
                )}
              </MoreList>
            )}
          </section>
        )}
        {loaded && creators.size > 0 && (
          <section>
            <SectionTitle count={creators.size}>{t.exhibition.creators}</SectionTitle>
            <MoreList className="rows" items={[...creators.values()]} step={10}>
              {(creator) => <li key={creator.id}><ArtistRow artist={creator} /></li>}
            </MoreList>
          </section>
        )}

        {exhibition.venues.length > 0 && (
          <section>
            <SectionTitle>{t.exhibition.venues(exhibition.venues.length)}</SectionTitle>
            <MoreList className="rows" items={exhibition.venues} step={5}>
              {(venue) => (
                <li key={venue.id}>
                  <PlaceRow href={paths.place("museum", venue.id)} title={format.name(venue)} detail={t.links.allHere} />
                  {extra?.venues[venue.id] && <InfoLinks info={extra.venues[venue.id]!} />}
                </li>
              )}
            </MoreList>
          </section>
        )}

        <SourceFoot id={id} updatedAt={exhibition.detailsFetchedAt} running={task.state === "running"} onReload={refresh} />
      </div>

      {library && visits.length === 0 && (
        <div className="action-bar">
          <Button className="button primary wide" onPress={() => setDialogOpen(true)}>{t.exhibition.wasThere}</Button>
        </div>
      )}
      {editing && <EditVisit visit={editing} onClose={() => setEditing(null)} />}
      {dialogOpen && (
        <VisitDialog
          exhibition={exhibition}
          onClose={() => setDialogOpen(false)}
          onSave={(input) => {
            void addVisit(exhibition, input, lang).then(() => {
              setSaved(true);
              // The new sticker appears at the top.
              scrollTo({ top: 0 });
            });
          }}
        />
      )}
    </>
  );
}
