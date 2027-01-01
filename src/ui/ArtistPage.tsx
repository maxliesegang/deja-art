import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Button } from "react-aria-components";
import { FILTER_FROM, PREVIEW_ROWS } from "../config";
import { filterExhibitions, groupByPhase } from "../domain/exhibitions";
import { todayIso } from "../domain/fuzzyDate";
import { findEncounters } from "../domain/search";
import { localeOf } from "../domain/locale";
import type { ExhibitionBase, Inception, PicturedWork, Qid } from "../domain/types";
import { needsArtist, refreshArtist, type RefreshResult } from "../services/sync";
import { db } from "../storage/db";
import {
  InfoLinks, Loading, MoreList, Notice, PageHead, SearchInput, SectionTitle, ShowAll, SourceFoot, WorkItem, WorkLink,
} from "./components";
import { useApp } from "./context";
import { CreditedPicture } from "./CreditedPicture";
import { Encounters } from "./Encounters";
import { ExhibitionRows, GroupedExhibitions } from "./ExhibitionList";
import { useLive, useTask } from "./hooks";
import { paths } from "./router";

/** Many artists are alive, so no exact birthdays. */
const yearOnly = ({ value, precision }: Inception): Inception =>
  value === null || precision === "decade" || precision === "century"
    ? { value, precision }
    : { value: value.slice(0, 4), precision: "year" };

export function ArtistPage({ id, complete }: {
  id: Qid;
  /** Only the exhibitions, but all of them. */
  complete: boolean;
}) {
  const { t, lang, format, library, online } = useApp();
  const { task, start } = useTask<RefreshResult>();
  const visitsSection = useRef<HTMLElement>(null);
  const worksSection = useRef<HTMLElement>(null);
  const exhibitionsSection = useRef<HTMLElement>(null);
  const data = useLive(async () => {
    const [artist, known] = await Promise.all([db.artists.get(id), db.creators.get(id)]);
    const exhibitions = (await db.exhibitions.bulkGet(artist?.exhibitionIds ?? [])).flatMap((item) => item ?? []);
    return { artist, known, exhibitions };
  }, id);
  const refresh = () =>
    void start(async () => {
      const result = await refreshArtist(id);
      // The entry was merged into another one: continue there.
      if (result.status === "ok" && result.id !== id) location.replace(complete ? paths.artistExhibitions(result.id) : paths.artist(result.id));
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
  const foot = artist && (
    <SourceFoot id={id} updatedAt={artist.fetchedAt} running={task.state === "running"} onReload={refresh} />
  );
  if (complete) {
    return (
      <>
        <PageHead back tone="neutral" title={t.artist.exhibitions}>
          {named && <p className="lead"><a href={paths.artist(id)}>{format.name(named)}</a></p>}
        </PageHead>
        <div className="content">
          {problem}
          {!artist && !problem && <Loading />}
          {artist && (exhibitions.length > 0 ? <AllExhibitions items={exhibitions} /> : <p>{t.exhibitions.noneAt(format.name(artist))}</p>)}
          {foot}
        </div>
      </>
    );
  }

  const hasVisits = Boolean(library?.visits.length);
  // Until they are loaded, "not recorded" would claim too much.
  const pending = new Set(library?.visits.map(({ exhibitionId }) => exhibitionId)
    .filter((visited) => !library.exhibitions.get(visited)?.detailsFetchedAt)).size;
  const isSelection = artist && artist.works.length > 0 && artist.works.length < artist.workCount;
  const preview = exhibitions.length >= FILTER_FROM;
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
        {artist && artist.works.length + exhibitions.length >= FILTER_FROM && (
          <Jumps
            to={[
              hasVisits && { section: visitsSection, label: t.nav.visits },
              { section: worksSection, label: t.artist.works },
              { section: exhibitionsSection, label: t.exhibitions.list, count: exhibitions.length },
            ]}
          />
        )}
        {hasVisits && (
          <section ref={visitsSection}>
            <SectionTitle>{t.artist.encounters}</SectionTitle>
            {encounters ? (
              <>
                {encounters.works.length > 0 && <p className="muted">{t.exhibition.worksRecorded(encounters.works.length)}</p>}
                <Encounters hit={encounters} pictures={pictures} />
              </>
            ) : <p>{pending > 0 ? t.search.pending(pending) : t.artist.notEncountered}</p>}
          </section>
        )}
        {!artist && !problem && <Loading />}

        {artist && (
          <>
            <section ref={worksSection}>
              <SectionTitle>{isSelection ? t.artist.bestKnown : t.artist.works}</SectionTitle>
              {artist.workCount === 0 ? <p>{t.artist.noWorks}</p> : (
                <p className="muted">
                  {isSelection ? t.artist.selection(artist.works.length, artist.workCount) : t.exhibition.worksRecorded(artist.workCount)}.{" "}
                  {artist.works.length > 0 ? t.artist.notShownHere : t.artist.noPictures}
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
                      {!artist.picturesFailed && <h3 className="subhead">{t.artist.withoutPicture}</h3>}
                      <MoreList className="items" items={unpictured} name="unpictured" step={5}>
                        {(work) => <WorkItem key={work.id} work={work} creators={null} heading="h4" />}
                      </MoreList>
                    </>
                  )}
                </>
              )}
            </section>
            <section ref={exhibitionsSection}>
              <SectionTitle count={exhibitions.length}>{t.artist.exhibitions}</SectionTitle>
              {exhibitions.length > 0
                ? <ExhibitionRows items={preview ? exhibitions.slice(0, PREVIEW_ROWS) : exhibitions} />
                : <p>{t.exhibitions.noneAt(format.name(artist))}</p>}
              {preview && <ShowAll href={paths.artistExhibitions(id)} count={exhibitions.length} title={t.artist.exhibitions} />}
            </section>
            {foot}
          </>
        )}
      </div>
    </>
  );
}

interface Jump {
  section: RefObject<HTMLElement | null>;
  label: string;
  count?: number;
}

/** What a long page holds, and a short way there. Buttons, because the address already names the page. */
function Jumps({ to }: { to: (Jump | false)[] }) {
  const { t, lang } = useApp();
  const jump = (section: HTMLElement | null) => {
    section?.scrollIntoView();
    const heading = section?.querySelector("h2");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  };
  return (
    <nav aria-label={t.artist.onThisPage}>
      <ul className="tags">
        {to.map((item) => item && (
          <li key={item.label}>
            <Button className="tag" onPress={() => jump(item.section.current)}>
              {item.label}
              {item.count ? <> <span className="count">{item.count.toLocaleString(localeOf(lang))}</span></> : null}
            </Button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Everything at once with a filter, in the same groups as on a museum's page. */
function AllExhibitions({ items }: { items: ExhibitionBase[] }) {
  const { t } = useApp();
  const [filter, setFilter] = useState("");
  const matches = filterExhibitions(items, filter);
  return (
    <>
      {items.length >= FILTER_FROM && (
        <SearchInput label={t.exhibitions.filter(items.length)} value={filter} onChange={setFilter} />
      )}
      <p className={filter.trim() && matches.length === 0 ? undefined : "visually-hidden"} role="status">
        {filter.trim() && (matches.length > 0 ? t.nearby.count(matches.length) : t.exhibitions.noMatch)}
      </p>
      <GroupedExhibitions exhibitions={matches} step={Infinity} />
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
