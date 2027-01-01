import type { ReactNode } from "react";
import { groupByPhase } from "../domain/exhibitions";
import { todayIso } from "../domain/fuzzyDate";
import type { ExhibitionBase, Qid } from "../domain/types";
import { rememberExhibition } from "../services/sync";
import { ExhibitionRow, MoreList, SectionTitle } from "./components";
import { useApp } from "./context";

export function ExhibitionRows({ items, name, at, step, end, country, venueNote, reason, action }: {
  items: ExhibitionBase[];
  /** See MoreList. */
  name?: string;
  at?: Qid;
  step?: number;
  end?: (item: ExhibitionBase) => ReactNode;
  country?: (item: ExhibitionBase) => string | null;
  venueNote?: (item: ExhibitionBase) => string | null;
  reason?: (item: ExhibitionBase) => ReactNode;
  action?: (item: ExhibitionBase) => ReactNode;
}) {
  return (
    <MoreList className="rows" items={items} name={name} step={step}>
      {(item) => (
        <ExhibitionRow
          key={item.id} exhibition={item} at={at} end={end?.(item)} country={country?.(item)}
          venueNote={venueNote?.(item)} reason={reason?.(item)} action={action?.(item)}
          onOpen={(base) => void rememberExhibition(base)}
        />
      )}
    </MoreList>
  );
}

export function GroupedExhibitions({ exhibitions, at, step }: { exhibitions: ExhibitionBase[]; at?: Qid; step?: number }) {
  const { t } = useApp();
  return groupByPhase(exhibitions, todayIso()).map(({ phase, items }) => (
    <section key={phase}>
      <SectionTitle count={items.length}>{t.exhibitions.phases[phase]}</SectionTitle>
      <ExhibitionRows items={items} name={phase} at={at} step={step} />
    </section>
  ));
}
