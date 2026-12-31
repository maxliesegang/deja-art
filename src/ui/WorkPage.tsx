import { Fragment, useEffect, useMemo } from "react";
import { usefulDescription } from "../domain/description";
import { groupByPhase } from "../domain/exhibitions";
import { todayIso } from "../domain/fuzzyDate";
import { indexSightings, isIdentifiable } from "../domain/sightings";
import type { Qid } from "../domain/types";
import { needsWork, refreshWork, type RefreshResult } from "../services/sync";
import { db } from "../storage/db";
import { About, InfoLinks, Loading, Notice, PageHead, SectionTitle, SourceFoot, VisitLinks } from "./components";
import { useApp } from "./context";
import { CreditedPicture } from "./CreditedPicture";
import { ExhibitionRows } from "./ExhibitionList";
import { useLive, useTask } from "./hooks";
import { paths } from "./router";

export function WorkPage({ id }: { id: Qid }) {
  const { t, lang, format, library, online } = useApp();
  const { task, start } = useTask<RefreshResult>();
  const data = useLive(async () => {
    const [details, known] = await Promise.all([db.workDetails.get(id), db.works.get(id)]);
    const exhibitions = (await db.exhibitions.bulkGet(details?.exhibitionIds ?? [])).flatMap((item) => item ?? []);
    // What an opened exhibition already told, for the time until the rest has arrived, or offline.
    const creators = (await db.creators.bulkGet(known?.creatorIds ?? [])).flatMap((item) => item ?? []);
    const thumbnail = known?.imageFile ? await db.thumbnails.get(known.imageFile) : undefined;
    return { details, known: known && { ...known, creators }, thumbnail: thumbnail?.picture ?? null, exhibitions };
  }, id);
  const refresh = () =>
    void start(async () => {
      const result = await refreshWork(id);
      // The entry was merged into another one: continue there.
      if (result.status === "ok" && result.id !== id) location.replace(paths.work(result.id));
      return result;
    });

  const needsRefresh = data !== undefined && needsWork(data.details);
  useEffect(() => {
    if (needsRefresh) refresh();
  }, [needsRefresh, online]);

  const visits = useMemo(() => (library ? indexSightings(library).byWork.get(id) : null) ?? [], [library, id]);
  const details = data?.details;
  const work = details ?? data?.known;
  const problem = task.state === "done" && task.value.status === "missing" ? (
    <Notice tone="error">{t.exhibition.missing}</Notice>
  ) : task.state === "failed" ? (
    <Notice tone="error" onRetry={refresh}>
      {format.error(task.error)}{work && ` ${t.savedDataStays}`}
    </Notice>
  ) : null;

  const year = work && format.inception(work.inception);
  const description = work && usefulDescription(details?.info.descriptions[lang], [work, ...work.creators, ...work.collections].map(format.name));
  const picture = details?.picture ?? data?.thumbnail;
  const facts = [
    { label: t.work.materials, text: format.names(details?.materials ?? []) },
    { label: t.work.size, text: details?.size && format.size(details.size) },
    { label: t.work.depicts, text: format.names(details?.depicts ?? []) },
    { label: t.work.collection, text: format.names(work?.collections ?? []) },
  ];
  // The visited ones are already listed as visits.
  const visited = new Set(visits.map(({ exhibitionId }) => exhibitionId));
  const exhibitions = groupByPhase((data?.exhibitions ?? []).filter((item) => !visited.has(item.id)), todayIso())
    .flatMap(({ items }) => items);
  return (
    <>
      <PageHead back tone="neutral" title={work ? format.name(work) : problem ? t.search.works : undefined}>
        {work && (
          <p className="lead">
            {work.creators.length === 0 && t.common.unknownCreator}
            {work.creators.map((creator, i) => (
              <Fragment key={creator.id}>
                {i > 0 && t.common.separator}
                {isIdentifiable(creator.id)
                  ? <a href={paths.artist(creator.id)}>{format.name(creator)}</a>
                  : format.name(creator)}
              </Fragment>
            ))}
          </p>
        )}
        {year && <p>{year}</p>}
        {/* For well-known works, pages elsewhere (P973) are often print shops; Wikipedia is the better start. */}
        {details && (
          <InfoLinks info={Object.keys(details.info.wikipedia).length > 0 ? { ...details.info, describedAt: null } : details.info} />
        )}
      </PageHead>
      <div className="content">
        {problem}
        {work && picture && (
          <div className="exhibit"><CreditedPicture picture={picture} alt={format.name(work)}>{null}</CreditedPicture></div>
        )}
        {visits.length > 0 && (
          <section>
            <SectionTitle>{t.artist.encounters}</SectionTitle>
            <p className="muted">{t.search.probablySeen}</p>
            <VisitLinks visits={visits} />
          </section>
        )}
        {work && (
          <About title={t.work.about} description={description} facts={facts}>
            {!picture && details && (details.pictureFailed
              ? <Notice onRetry={task.state === "running" ? undefined : refresh}>{t.artist.picturesFailed}</Notice>
              : <p className="muted">{t.work.noPicture}</p>)}
          </About>
        )}
        {!details && !problem && <Loading />}
        {details && (
          <>
            {(exhibitions.length > 0 || visits.length === 0) && (
              <section>
                <SectionTitle count={exhibitions.length}>{visits.length > 0 ? t.work.otherExhibitions : t.artist.exhibitions}</SectionTitle>
                {exhibitions.length > 0 ? <ExhibitionRows items={exhibitions} /> : <p>{t.exhibitions.noneAt(format.name(details))}</p>}
              </section>
            )}
            <SourceFoot id={id} updatedAt={details.fetchedAt} running={task.state === "running"} onReload={refresh} />
          </>
        )}
      </div>
    </>
  );
}
