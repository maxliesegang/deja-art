import { Fragment, useEffect, useRef, useState } from "react";
import { Button } from "react-aria-components";
import { WIKIDATA_ENTITY_URL } from "../config";
import { usefulDescription } from "../domain/description";
import { mayBeOpen, mayHaveOpened, organizersToShow, phaseOf } from "../domain/exhibitions";
import { isIdentifiable, sortVisits } from "../domain/sightings";
import type { Creator, Qid, Visit, Work } from "../domain/types";
import { needsDetails, refreshExhibition, refreshThumbnails, type RefreshResult } from "../services/sync";
import { addVisit } from "../services/visits";
import { db } from "../storage/db";
import {
  About, ArtistTag, EditButton, ExternalLink, InfoLinks, Loading, MoreList, Notice, PageHead, SectionTitle, Sheet, SourceFoot,
  Sticker, stickerColor, WorkItem,
} from "./components";
import { useApp } from "./context";
import { KnownHere } from "./Encounters";
import { useLive, useTask, useToday } from "./hooks";
import { navigate, paths } from "./router";
import { EditVisit, VisitDialog } from "./VisitDialog";

/** A gallery needs a picture for at least every third work; otherwise a compact list reads better. */
const MIN_PICTURE_SHARE = 3;

export function ExhibitionPage({ id }: { id: Qid }) {
  const { t, lang, format, library, online } = useApp();
  const [dialog, setDialog] = useState<"visit" | "check-in" | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);
  const today = useToday();
  const [editing, setEditing] = useState<Visit | null>(null);
  const [contributing, setContributing] = useState(false);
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

  const visits = library ? sortVisits(library.visits.filter((visit) => visit.exhibitionId === id), library.exhibitions) : [];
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
        <PageHead back tone={stickerColor(id)} title={problem ? t.exhibitions.list : undefined} />
        <div className="content">{problem ?? <Loading />}</div>
      </>
    );
  }

  const { exhibition, works, creators, pictures } = data;
  const loaded = exhibition.detailsFetchedAt !== null;
  const { extra } = exhibition;
  const organizers = organizersToShow(exhibition);
  const description = usefulDescription(extra?.info.descriptions[lang], [exhibition, ...exhibition.venues, ...organizers].map(format.name));
  // Decided by what is recorded, not by what has loaded, so the layout does not switch later.
  const asGallery = works.filter(({ imageFile }) => imageFile).length * MIN_PICTURE_SHARE >= works.length;
  // An artist who is also the subject is already listed among the names.
  const facts = [
    { label: t.exhibition.subjects, text: format.names((extra?.subjects ?? []).filter(({ id }) => !creators.has(id))) },
    { label: t.exhibition.curators, text: format.names(extra?.curators ?? []) },
  ];
  // Wikidata has no order of its own. By name, an artist's works hang together and a label is quick to find.
  const artists = [...creators.values()].sort((a, b) =>
    Number(isIdentifiable(b.id)) - Number(isIdentifiable(a.id)) || format.name(a).localeCompare(format.name(b), lang));
  const position = new Map(artists.map(({ id }, i) => [id, i]));
  const place = (work: Work) => Math.min(artists.length, ...work.creatorIds.flatMap((id) => position.get(id) ?? []));
  const hung = [...works].sort((a, b) =>
    place(a) - place(b) || (a.inception.value ?? "9").localeCompare(b.inception.value ?? "9"));
  // The list of names starts with those who shaped the exhibition; equal numbers stay in order of name.
  const workCount = new Map<Qid, number>();
  for (const id of works.flatMap(({ creatorIds }) => creatorIds)) workCount.set(id, (workCount.get(id) ?? 0) + 1);
  const byWorkCount = [...artists].sort((a, b) =>
    Number(isIdentifiable(b.id)) - Number(isIdentifiable(a.id)) || (workCount.get(b.id) ?? 0) - (workCount.get(a.id) ?? 0));
  // In a solo exhibition, the name above the list is enough.
  const solo = artists.length === 1 && works.every(({ creatorIds }) => creatorIds.length === 1);
  const workCreators: Map<Qid, Creator> | null = solo ? null : creators;
  const phase = phaseOf(exhibition, today);
  const current = phase === "running" || phase === "upcoming";
  const isHere = visits.some((visit) => visit.date.value === today);
  const opened = mayHaveOpened(exhibition, today);
  const canBeHere = !isHere && mayBeOpen(exhibition, today);
  /** One tap, then straight to looking up works. Only a touring exhibition needs to know where. */
  const checkIn = () => {
    if (exhibition.venues.length > 1) return setDialog("check-in");
    setCheckingIn(true);
    void addVisit(exhibition, { date: { value: today, precision: "day" }, venueId: exhibition.venues[0]?.id ?? null }, lang)
      .then(() => navigate(paths.home))
      .finally(() => setCheckingIn(false));
  };

  return (
    <>
      <PageHead back tone={stickerColor(id)} title={format.name(exhibition)}>
        <p className="lead">
          {exhibition.venues.length === 0 && t.common.unknownVenue}
          {exhibition.venues.map((venue, i) => (
            <Fragment key={venue.id}>
              {i > 0 && t.common.separator}<a href={paths.place("museum", venue.id)}>{format.name(venue)}</a>
            </Fragment>
          ))}
        </p>
        {organizers.length > 0 && <p>{t.exhibition.organizers} {format.names(organizers)}</p>}
        <p>{current && <><strong>{t.exhibitions.phases[phase]}</strong>{t.common.separator}</>}{format.period(exhibition.start, exhibition.end) ?? t.common.unknownDate}</p>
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
                const forgotten = visit.date.value === null && format.run(exhibition) !== null;
                // The head already names the period.
                const text = format.list([
                  forgotten ? t.visit.someTime : format.visit(visit, library).date, exhibition.venues.length > 1 && visit.venueSnapshot,
                ]);
                return (
                  <li key={visit.id} className="visit">
                    <div className="row">
                      <Sticker id={id} date={visit.date} />
                      <p className="row-title">{text}</p>
                    </div>
                    <EditButton label={text} onPress={() => setEditing(visit)} />
                  </li>
                );
              })}
            </ul>
            {opened && <Button className="button small quiet" onPress={() => setDialog("visit")}>{t.exhibition.again}</Button>}
          </section>
        )}

        {!loaded && !problem && <Loading />}
        {!loaded && problem && !missing && <p>{t.exhibition.notLoaded}</p>}

        {loaded && <KnownHere exhibition={exhibition} pictures={pictures} />}

        <About title={t.exhibition.about} description={description} facts={facts} />

        {loaded && artists.length > 0 && (
          <section>
            <SectionTitle count={artists.length}>{t.exhibition.creators}</SectionTitle>
            <MoreList className="tags" items={byWorkCount} name="artists" step={12}>
              {(artist) => <ArtistTag key={artist.id} artist={artist} workCount={workCount.get(artist.id)} />}
            </MoreList>
          </section>
        )}
        {loaded && (
          <section>
            <SectionTitle count={works.length}>{t.exhibition.works}</SectionTitle>
            {works.length > 0 && (
              <MoreList className={`works ${asGallery ? "tiles" : "items"}`} items={hung} name="works" step={20}>
                {(work) => (
                  <WorkItem
                    key={work.id} work={work} creators={workCreators} collections tile={asGallery}
                    picture={work.imageFile ? pictures.get(work.imageFile) : null}
                  />
                )}
              </MoreList>
            )}
            <p className="muted">
              {works.length === 0 ? t.exhibition.noWorks : t.exhibition.incomplete}{" "}
              <Button className="text-button" onPress={() => setContributing(true)}>{t.exhibition.contribute.ask}</Button>
            </p>
          </section>
        )}

        {(loaded || problem) && (
          <SourceFoot id={id} updatedAt={exhibition.detailsFetchedAt} running={task.state === "running"} onReload={refresh} />
        )}
      </div>

      {library && (isHere || canBeHere || (opened && visits.length === 0)) && (
        <div className="action-bar">
          {isHere && <a className="button primary wide" href={paths.home}>{t.home.lookUp}</a>}
          {canBeHere && (
            <Button className="button primary wide" isDisabled={checkingIn} onPress={checkIn}>{t.exhibition.here}</Button>
          )}
          {opened && visits.length === 0 && (
            <Button className={`button wide ${canBeHere ? "quiet" : "primary"}`} onPress={() => setDialog("visit")}>
              {t.exhibition.wasThere}
            </Button>
          )}
        </div>
      )}
      <Sheet title={t.exhibition.contribute.ask} isOpen={contributing} onClose={() => setContributing(false)}>
        <p>{t.exhibition.contribute.text}</p>
        <p className="links">
          <ExternalLink href={`${WIKIDATA_ENTITY_URL}${id}?uselang=${lang}`}>{t.exhibition.contribute.open}</ExternalLink>
        </p>
      </Sheet>
      {editing && <EditVisit visit={editing} onClose={() => setEditing(null)} />}
      {dialog && (
        <VisitDialog
          exhibition={exhibition}
          checkIn={dialog === "check-in"}
          onClose={() => setDialog(null)}
          onSave={(input) => {
            void addVisit(exhibition, input, lang).then(() => {
              if (dialog === "check-in" && input.date.value === today) return navigate(paths.home);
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
