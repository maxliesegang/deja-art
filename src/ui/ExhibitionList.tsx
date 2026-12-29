import { groupByPhase } from "../domain/exhibitions";
import { todayIso } from "../domain/fuzzyDate";
import type { ExhibitionBase, Qid } from "../domain/types";
import { rememberExhibition } from "../services/sync";
import { ExhibitionRow, MoreList, SectionTitle } from "./components";
import { useApp } from "./context";

export function ExhibitionRows({ items, at }: { items: ExhibitionBase[]; at?: Qid }) {
  return (
    <MoreList className="rows" items={items}>
      {(item) => <ExhibitionRow key={item.id} exhibition={item} at={at} onOpen={(base) => void rememberExhibition(base)} />}
    </MoreList>
  );
}

export function GroupedExhibitions({ exhibitions, at }: { exhibitions: ExhibitionBase[]; at?: Qid }) {
  const { t } = useApp();
  return groupByPhase(exhibitions, todayIso()).map(({ phase, items }) => (
    <section key={phase}>
      <SectionTitle count={items.length}>{t.exhibitions.phases[phase]}</SectionTitle>
      <ExhibitionRows items={items} at={at} />
    </section>
  ));
}
