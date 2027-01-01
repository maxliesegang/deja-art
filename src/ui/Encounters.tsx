import { useMemo, type ReactNode } from "react";
import { findOverlap } from "../domain/overlap";
import type { CreatorHit, WorkHit } from "../domain/search";
import { groupByVisits } from "../domain/sightings";
import type { Exhibition, Picture, Visit } from "../domain/types";
import { ArtistRow, MoreList, SectionTitle, VisitLinks, WorkItem } from "./components";
import { useApp } from "./context";
import { useToday } from "./hooks";

export type Pictures = Map<string, Picture | null>;

/**
 * Visits, each shown once, with everything that was probably seen there below.
 * What was only seen today comes last: the question is where it was before.
 */
export function SeenGroups<T extends { visits: Visit[] }>({ items, children }: {
  items: T[];
  children: (item: T) => ReactNode;
}) {
  const { t } = useApp();
  const today = useToday();
  const onlyToday = (visits: Visit[]) => visits.every(({ date }) => date.value === today);
  const groups = groupByVisits(items).sort((a, b) => Number(onlyToday(a.visits)) - Number(onlyToday(b.visits)));
  return (
    <MoreList className="groups" items={groups} name={`seen ${groups[0]?.key}`} step={10}>
      {(group) => (
        <li key={group.key}>
          <VisitLinks visits={group.visits} />
          <p className="muted">{t.search.probablySeen}</p>
          <MoreList className="items" items={group.items} name={`seen at ${group.key}`} step={5}>{children}</MoreList>
        </li>
      )}
    </MoreList>
  );
}

export function SeenWorks({ hits, nested, heading, pictures }: {
  hits: WorkHit[];
  /** Below the artist's name, which is then not repeated. */
  nested?: boolean;
  heading?: "h3" | "h4";
  pictures?: Pictures;
}) {
  return (
    <SeenGroups items={hits}>
      {({ work, creators }) => (
        <WorkItem
          key={work.id} work={work} creators={nested ? null : creators} heading={heading}
          picture={work.imageFile ? pictures?.get(work.imageFile) : null}
        />
      )}
    </SeenGroups>
  );
}

/** What the visited exhibitions showed by one artist, or that the artist was represented there. */
export function Encounters({ hit, heading, pictures }: {
  hit: CreatorHit;
  heading?: "h3" | "h4";
  pictures?: Pictures;
}) {
  const { t } = useApp();
  return (
    <>
      {hit.works.length > 0 && <SeenWorks hits={hit.works} nested heading={heading} pictures={pictures} />}
      {hit.visitsWithoutWorks.length > 0 && (
        <div className="represented">
          <VisitLinks visits={hit.visitsWithoutWorks} />
          <p className="muted">{t.search.creatorOnly}</p>
        </div>
      )}
    </>
  );
}

/** What an exhibition shares with the other visits. Nothing at all if there are no others. */
export function KnownHere({ exhibition, pictures, sayNone }: {
  exhibition: Exhibition;
  pictures?: Pictures;
  /** Where people expect an answer, "nothing" is one too. */
  sayNone?: boolean;
}) {
  const { t, library } = useApp();
  const overlap = useMemo(() => (library ? findOverlap(exhibition, library) : null), [exhibition, library]);
  if (!library || !overlap || library.visits.every((visit) => visit.exhibitionId === exhibition.id)) return null;
  const known = [...overlap.works, ...overlap.creators];
  if (known.length === 0 && !sayNone) return null;
  return (
    <section>
      <SectionTitle count={overlap.works.length}>{t.exhibition.known}</SectionTitle>
      {known.length === 0 ? (
        // Without any names or works, a comparison would claim too much.
        <p>{exhibition.workIds.length + exhibition.creatorIds.length === 0 ? t.exhibition.noWorks : t.exhibition.knownNone}</p>
      ) : (
        <SeenGroups items={known}>
          {(item) => "work" in item ? (
            <WorkItem
              key={item.work.id} work={item.work} creators={library.creators}
              picture={item.work.imageFile ? pictures?.get(item.work.imageFile) : null}
            />
          ) : (
            <li key={item.creator.id}><h3><ArtistRow artist={item.creator} /></h3></li>
          )}
        </SeenGroups>
      )}
    </section>
  );
}
