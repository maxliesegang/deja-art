import { CheckIcon, PlusIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Button } from "react-aria-components";
import { certainDate, groupByPhase, mayHaveOpened } from "../domain/exhibitions";
import { sortVisits } from "../domain/sightings";
import type { ExhibitionBase, Qid } from "../domain/types";
import { addVisit, deleteVisit } from "../services/visits";
import { EditButton, MoreList, Sticker } from "./components";
import { useApp } from "./context";
import { useToday } from "./hooks";
import { EditVisit } from "./VisitDialog";

/** Visits added here since the app was opened. Only these can be taken back with a tap. */
const justAdded = new Set<string>();

/** Exhibitions to tick off. One tap saves a visit with the date that is certain; a closer one can follow. */
export function CollectRows({ exhibitions, name, at, ranked }: {
  exhibitions: ExhibitionBase[];
  /** See MoreList. */
  name?: string;
  /** The museum whose list this is. */
  at?: Qid;
  /** Already in a useful order. */
  ranked?: boolean;
}) {
  const today = useToday();
  const possible = exhibitions.filter((exhibition) => mayHaveOpened(exhibition, today));
  const items = ranked ? possible : groupByPhase(possible, today).flatMap((group) => group.items);
  return (
    <MoreList className="rows" items={items} name={name}>
      {(item) => <CollectRow key={item.id} exhibition={item} at={at} />}
    </MoreList>
  );
}

function CollectRow({ exhibition, at }: { exhibition: ExhibitionBase; at?: Qid }) {
  const { t, lang, format, library } = useApp();
  const today = useToday();
  const [editing, setEditing] = useState(false);
  const { id, venues } = exhibition;
  const visit = library && sortVisits(library.visits.filter(({ exhibitionId }) => exhibitionId === id), library.exhibitions)[0];
  // The list follows the database with a short delay, in which a second tap must not count.
  const busy = useRef(false);
  useEffect(() => { busy.current = false; }, [visit?.id]);

  const toggle = async () => {
    if (busy.current || !library) return;
    busy.current = true;
    try {
      if (visit) return await deleteVisit(visit.id);
      const venueId = venues.find((venue) => venue.id === at)?.id ?? (venues.length === 1 ? venues[0]!.id : null);
      justAdded.add(await addVisit(exhibition, { date: certainDate(exhibition, today), venueId }, lang, { several: true }));
    } catch {
      busy.current = false;
    }
  };

  const onlyHere = venues.length === 1 && venues[0]?.id === at;
  const period = format.period(exhibition.start, exhibition.end);
  const content = (
    <>
      {visit ? <Sticker id={id} date={visit.date} /> : (
        <span className="sticker blank" aria-hidden="true"><PlusIcon size={22} weight="bold" /></span>
      )}
      <span className="row-text">
        <span className="row-title">{format.name(exhibition)}</span>
        {!onlyHere && <span>{venues.length ? format.names(venues) : t.common.unknownVenue}</span>}
        {period && <span className="muted">{period}</span>}
      </span>
    </>
  );
  // Older visits, and those with a date of their own, are too valuable for a stray tap.
  const canToggle = !visit || (justAdded.has(visit.id) && visit.updatedAt === visit.createdAt);
  return (
    <li className="visit collect">
      {canToggle
        ? <Button className="row" aria-pressed={visit !== undefined} onPress={() => void toggle()}>{content}</Button>
        : <div className="row">{content}<span className="visually-hidden">{t.exhibitions.visited}</span></div>}
      {visit && <EditButton label={format.name(exhibition)} onPress={() => setEditing(true)} />}
      {editing && visit && <EditVisit visit={visit} onClose={() => setEditing(false)} />}
    </li>
  );
}

/** Shows that the effort pays off: how many names can be looked up by now. */
export function CollectBar({ done }: { done: string }) {
  const { t, library } = useApp();
  const visited = new Set(library?.visits.map(({ exhibitionId }) => exhibitionId)).size;
  if (!library || visited === 0) return null;
  return (
    <div className="action-bar collected">
      <p role="status">{t.collect.progress(visited, library.creators.size)}</p>
      <a className="button primary" href={done}><CheckIcon size={20} weight="bold" aria-hidden="true" /> {t.collect.done}</a>
    </div>
  );
}
