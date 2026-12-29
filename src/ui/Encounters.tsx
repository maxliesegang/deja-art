import type { ReactNode } from "react";
import type { CreatorHit, WorkHit } from "../domain/search";
import { groupByVisits } from "../domain/sightings";
import type { Picture, Visit } from "../domain/types";
import { MoreList, VisitLinks, WorkItem } from "./components";
import { useApp } from "./context";

export type Pictures = Map<string, Picture | null>;

/** Visits, each shown once, with everything that was probably seen there below. */
export function SeenGroups<T extends { visits: Visit[] }>({ items, children }: {
  items: T[];
  children: (item: T) => ReactNode;
}) {
  const { t } = useApp();
  return (
    <MoreList className="groups" items={groupByVisits(items)} step={10}>
      {(group) => (
        <li key={group.key}>
          <VisitLinks visits={group.visits} />
          <p className="muted">{t.search.probablySeen}</p>
          <MoreList className="items" items={group.items} step={5}>{children}</MoreList>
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
