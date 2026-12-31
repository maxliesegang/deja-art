import { useId, useState } from "react";
import { Button, Label, Radio, RadioGroup } from "react-aria-components";
import { dateRange, isValidFuzzyDate, todayIso } from "../domain/fuzzyDate";
import { localeOf } from "../domain/locale";
import type { ExhibitionBase, FuzzyDate, Qid, Visit } from "../domain/types";
import { deleteVisit, updateVisit } from "../services/visits";
import { Confirm, Notice, Sheet } from "./components";
import { useApp } from "./context";

export interface VisitInput {
  date: FuzzyDate;
  venueId: Qid | null;
}

const UNKNOWN_VENUE = "unknown";

/** Mount it only while open, so that every opening starts with fresh values. */
export function VisitDialog({ exhibition, initial, checkIn, onSave, onDelete, onClose }: {
  /** Undefined if the exhibition is not cached; then only the date can be edited. */
  exhibition: ExhibitionBase | undefined;
  initial?: VisitInput;
  /** Someone is there right now, so only the venue is asked for. */
  checkIn?: boolean;
  onSave: (input: VisitInput) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const { t, lang, format } = useApp();
  const today = todayIso();
  // Nobody was at a past exhibition today, so start with the year it opened.
  const end = exhibition && dateRange(exhibition.end);
  const opened = !initial && end && end.last < today ? (exhibition.start.value ?? exhibition.end.value) : null;
  const start = initial?.date.value ?? opened ?? today;
  const [precision, setPrecision] = useState(initial?.date.precision ?? (opened ? "year" : "day"));
  const [day, setDay] = useState(start.length === 10 ? start : today);
  const [month, setMonth] = useState(start.slice(5, 7) || today.slice(5, 7));
  const [year, setYear] = useState(start.slice(0, 4));
  const venues = exhibition?.venues ?? [];
  const mustChoose = venues.length > 1;
  const [venue, setVenue] = useState<string | null>(
    initial ? (initial.venueId ?? UNKNOWN_VENUE) : mustChoose ? null : (venues[0]?.id ?? UNKNOWN_VENUE),
  );
  const [error, setError] = useState<string | null>(null);
  const ids = useId();

  const date: FuzzyDate =
    precision === "unknown" ? { value: null, precision }
    : precision === "day" ? { value: day, precision }
    : precision === "month" ? { value: `${year}-${month}`, precision }
    : { value: year, precision };

  const range = dateRange(date);
  const valid = isValidFuzzyDate(date) && (!range || range.first <= today);
  const period = exhibition && format.period(exhibition.start, exhibition.end);
  const from = exhibition && dateRange(exhibition.start);
  const outside = valid && range && ((from && range.last < from.first) || (end && range.first > end.last));

  const save = () => {
    if (!valid) return setError(t.visit.invalid);
    if (venue === null) return setError(t.visit.chooseVenue);
    onSave({
      date,
      venueId: exhibition
        ? (venues.find(({ id }) => id === venue)?.id ?? null)
        : (initial?.venueId ?? null),
    });
    onClose();
  };

  const monthName = new Intl.DateTimeFormat(localeOf(lang), { month: "long", timeZone: "UTC" });
  return (
    <Sheet title={checkIn ? t.visit.whereNow : t.visit.title} isOpen onClose={onClose}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        {!checkIn && exhibition && period && <p>{t.visit.run(period)}</p>}
        {!checkIn && <RadioGroup
          className="segments"
          value={precision}
          onChange={(value) => { setPrecision(value as FuzzyDate["precision"]); setError(null); }}
        >
          <Label>{t.visit.precision}</Label>
          <div>
            {(["day", "month", "year", "unknown"] as const).map((value) => (
              <Radio key={value} value={value}>{t.visit[value]}</Radio>
            ))}
          </div>
        </RadioGroup>}

        {!checkIn && precision !== "unknown" && (
          <div className="fields">
            {precision === "day" && (
              <div>
                <label htmlFor={`${ids}d`}>{t.visit.day}</label>
                <input id={`${ids}d`} type="date" max={today} value={day} onChange={(e) => setDay(e.target.value)} />
              </div>
            )}
            {precision === "month" && (
              <div>
                <label htmlFor={`${ids}m`}>{t.visit.month}</label>
                <select id={`${ids}m`} value={month} onChange={(e) => setMonth(e.target.value)}>
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i} value={String(i + 1).padStart(2, "0")}>
                      {monthName.format(new Date(Date.UTC(2000, i, 1)))}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {precision !== "day" && (
              <div>
                <label htmlFor={`${ids}y`}>{t.visit.year}</label>
                <input
                  id={`${ids}y`} inputMode="numeric" maxLength={4} value={year}
                  onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))}
                />
              </div>
            )}
          </div>
        )}

        {outside && period && (
          <Notice>{t.visit.outside(period)}</Notice>
        )}

        {mustChoose && (
          <RadioGroup className="choices" value={venue} onChange={(value) => { setVenue(value); setError(null); }}>
            <Label className={checkIn ? "visually-hidden" : "react-aria-Label"}>{checkIn ? t.visit.whereNow : t.visit.venue}</Label>
            {venues.map((item) => <Radio key={item.id} value={item.id}>{format.name(item)}</Radio>)}
            {!checkIn && <Radio value={UNKNOWN_VENUE}>{t.visit.venueUnknown}</Radio>}
          </RadioGroup>
        )}

        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" className="button primary wide">{checkIn ? t.exhibition.here : t.common.save}</Button>
        {onDelete && <Button className="button danger wide" onPress={onDelete}>{t.common.delete}</Button>}
      </form>
    </Sheet>
  );
}

/** Change or delete a saved visit. */
export function EditVisit({ visit, onClose }: { visit: Visit; onClose: () => void }) {
  const { t, lang, format, library } = useApp();
  const [deleting, setDeleting] = useState(false);
  if (deleting) {
    return (
      <Confirm
        isOpen
        title={t.history.deleteTitle}
        text={t.history.deleteText(format.visit(visit, library).title)}
        onClose={onClose}
        onConfirm={() => void deleteVisit(visit.id)}
      />
    );
  }
  return (
    <VisitDialog
      exhibition={library?.exhibitions.get(visit.exhibitionId)}
      initial={visit}
      onClose={onClose}
      onSave={(input) => void updateVisit(visit, input, lang)}
      onDelete={() => setDeleting(true)}
    />
  );
}
