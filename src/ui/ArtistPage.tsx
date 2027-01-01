import { useEffect, useMemo } from "react";
import { groupByPhase } from "../domain/exhibitions";
import { todayIso } from "../domain/fuzzyDate";
import { findEncounters } from "../domain/search";
import type { Inception, PicturedWork, Qid } from "../domain/types";
import { needsArtist, refreshArtist, type RefreshResult } from "../services/sync";
import { db } from "../storage/db";
import { InfoLinks, Loading, MoreList, Notice, PageHead, SectionTitle, SourceFoot, WorkItem, WorkLink } from "./components";
import { useApp } from "./context";
import { CreditedPicture } from "./CreditedPicture";
import { Encounters } from "./Encounters";
import { ExhibitionRows } from "./ExhibitionList";
import { useLive, useTask } from "./hooks";
import { paths } from "./router";

/** Many artists are alive, so no exact birthdays. */
const yearOnly = ({ value, precision }: Inception): Inception =>
  value === null || precision === "decade" || precision === "century"
    ? { value, precision }
    : { value: value.slice(0, 4), precision: "year" };

export function ArtistPage({ id }: { id: Qid }) {
  const { t, lang, format, library, online } = useApp();
  const { task, start } = useTask<RefreshResult>();
  const data = useLive(async () => {
    const [artist, known] = await Promise.all([db.artists.get(id), db.creators.get(id)]);
    const exhibitions = (await db.exhibitions.bulkGet(artist?.exhibitionIds ?? [])).flatMap((item) => item ?? []);
    return { artist, known, exhibitions };
  }, id);
  const refresh = () =>
    void start(async () => {
      const result = await refreshArtist(id);
      // The entry was merged into another one: continue there.
      if (result.status === "ok" && result.id !== id) location.replace(paths.artist(result.id));
      return result;
    });

  const needsRefresh = data !== undefined && needsArtist(data.artist);
  useEffect(() => {
    if (needsRefresh) refresh();
  }, [needsRefresh, online]);

  const encounters = useMemo(() => (library ? findEncounters(id, library) : null), [library, id]);
  // Pictures already known from opened exhibitions.
  const files = [...new Set(encounters?.works.flatMap(({ work }) => work.imageFile ?? []))];
  const pictures = useLive(async () => {
    const thumbnails = await db.thumbnails.bulkGet(files);
    return new Map(thumbnails.flatMap((item) => (item ? [[item.file, item.picture] as const] : [])));
  }, files.join("|"));
  const artist = data?.artist;
  const named = artist ?? data?.known;
  const problem = task.state === "done" && task.value.status === "missing" ? (
    <Notice tone="error">{t.exhibition.missing}</Notice>
  ) : task.state === "failed" ? (
    <Notice tone="error" onRetry={refresh}>
      {format.error(task.error)}{artist && ` ${t.savedDataStays}`}
    </Notice>
  ) : null;

  const birth = artist && format.inception(yearOnly(artist.birth));
  const death = artist && format.inception(yearOnly(artist.death));
  const life = birth && death ? `${birth} – ${death}` : birth ? t.artist.born(birth) : death && t.artist.died(death);
  const description = artist?.info.descriptions[lang];
  // Many descriptions already end in "(1853–1890)".
  const lifeInDescription = birth && description?.includes(birth) && (!death || description.includes(death));
  const exhibitions = groupByPhase(data?.exhibitions ?? [], todayIso()).flatMap(({ items }) => items);
  const pictured = artist?.works.filter(({ picture }) => picture) ?? [];
  const unpictured = artist?.works.filter(({ picture }) => !picture) ?? [];
  return (
    <>
      <PageHead back tone="neutral" title={named ? format.name(named) : problem ? t.search.creators : undefined}>
        {description && <p>{description}</p>}
        {life && !lifeInDescription && <p>{life}</p>}
        {/* For people, pages elsewhere (P973) are rarely useful. */}
        {artist && <InfoLinks info={{ ...artist.info, describedAt: null }} />}
      </PageHead>
      <div className="content">
        {problem}
        {encounters && (
          <section>
            <SectionTitle count={encounters.works.length}>{t.artist.encounters}</SectionTitle>
            <Encounters hit={encounters} pictures={pictures} />
          </section>
        )}
        {!artist && !problem && <Loading />}

        {artist && (
          <>
            <section>
              <SectionTitle>{t.artist.works}</SectionTitle>
              {artist.workCount === 0 ? <p>{t.artist.noWorks}</p> : (
                <p className="muted">
                  {t.exhibition.worksRecorded(artist.workCount)}. {artist.works.length > 0 ? t.artist.selection : t.artist.noPictures}
                </p>
              )}
              {artist.picturesFailed && artist.works.length > 0 && (
                <Notice onRetry={task.state === "running" ? undefined : refresh}>{t.artist.picturesFailed}</Notice>
              )}
              {artist.works.length > 0 && (
                <>
                  {pictured.length > 0 && (
                    <MoreList className="gallery" items={pictured} name="works" step={6}>
                      {(work) => <PicturedItem key={work.id} work={work} />}
                    </MoreList>
                  )}
                  {unpictured.length > 0 && (
                    <>
                      {!artist.picturesFailed && <h3>{t.artist.withoutPicture}</h3>}
                      <MoreList className="items" items={unpictured} name="unpictured" step={10}>
                        {(work) => <WorkItem key={work.id} work={work} creators={null} heading="h4" />}
                      </MoreList>
                    </>
                  )}
                </>
              )}
            </section>
            <section>
              <SectionTitle count={exhibitions.length}>{t.artist.exhibitions}</SectionTitle>
              {exhibitions.length > 0 ? <ExhibitionRows items={exhibitions} name="exhibitions" /> : <p>{t.exhibitions.noneAt(format.name(artist))}</p>}
            </section>
            <SourceFoot id={id} updatedAt={artist.fetchedAt} running={task.state === "running"} onReload={refresh} />
          </>
        )}
      </div>
    </>
  );
}

function PicturedItem({ work }: { work: PicturedWork }) {
  const { format } = useApp();
  const title = format.name(work);
  const year = format.inception(work.inception);
  return (
    <li>
      <CreditedPicture picture={work.picture} alt={title}>
        <h3><WorkLink work={work} /></h3>
        {year && <p>{year}</p>}
      </CreditedPicture>
    </li>
  );
}
