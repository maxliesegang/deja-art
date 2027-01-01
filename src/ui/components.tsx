import { ArrowLeftIcon, ArrowSquareOutIcon, CaretRightIcon, MapPinIcon, PencilSimpleIcon, WarningCircleIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Button, Dialog, Heading, Input, Label, Modal, ModalOverlay, SearchField,
} from "react-aria-components";
import { APP_NAME, ENDS_SOON_DAYS, WIKIDATA_ENTITY_URL } from "../config";
import { endsWithin, phaseOf, visitWindow } from "../domain/exhibitions";
import { localeOf } from "../domain/locale";
import { isIdentifiable } from "../domain/sightings";
import {
  LANGUAGES, type Creator, type ExhibitionBase, type FuzzyDate, type Info, type Lang, type Named, type Picture,
  type Qid, type Visit, type Work,
} from "../domain/types";
import { messages } from "../i18n";
import { useApp } from "./context";
import { CreditedPicture } from "./CreditedPicture";
import { useToday } from "./hooks";
import { paths } from "./router";

/** Stable colour per exhibition, so a visit is recognisable wherever it appears. */
export const stickerColor = (id: Qid): `hue-${number}` => `hue-${Number(id.slice(1)) % 6}`;

/**
 * The field every page starts with. Yellow for the main pages, the sticker's colour for an exhibition,
 * neutral for places and people.
 */
export function PageHead({ title, tone, back, action, children }: {
  /** Undefined while the name is not known yet. */
  title: string | undefined;
  tone: "brand" | "neutral" | `hue-${number}`;
  back?: boolean;
  /** One short button next to the title. */
  action?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useApp();
  const head = useRef<HTMLElement>(null);
  const shown = title ?? t.common.loading;
  // Without dependencies, because some pages stay mounted while hidden and must not name the window then.
  useEffect(() => {
    if (head.current?.offsetParent) document.title = `${shown} · ${APP_NAME}`;
  });
  return (
    <header className={`head ${tone}`} ref={head}>
      {back && <BackButton />}
      {action ? <div className="title-line"><h1 tabIndex={-1}>{shown}</h1>{action}</div> : <h1 tabIndex={-1}>{shown}</h1>}
      {children}
    </header>
  );
}

/** A section's heading, with the number of entries if there are any. */
export function SectionTitle({ count, children }: { count?: number; children: ReactNode }) {
  const { lang } = useApp();
  return <h2>{children}{count ? <> <span className="count">{count.toLocaleString(localeOf(lang))}</span></> : null}</h2>;
}

/** The year an exhibition ran, or "2019/20", as long as it narrows a forgotten date down. */
function yearsOf(exhibition: ExhibitionBase | undefined, today: string): string | null {
  const window = exhibition && visitWindow(exhibition, today);
  const [start, end] = [window?.start.value?.slice(0, 4), window?.end.value?.slice(0, 4)];
  if (!start || !end) return null;
  return start === end ? start : Number(end) - Number(start) === 1 ? `${start}/${end.slice(2)}` : null;
}

function stickerText({ value, precision }: FuzzyDate, years: string | null, lang: Lang): [string, string] {
  if (value === null) return years ? ["?", years] : ["", "?"];
  const [year = "", month = "1", day = ""] = value.split("-");
  if (precision === "year") return ["", year];
  const name = new Intl.DateTimeFormat(localeOf(lang), { month: "short", timeZone: "UTC" })
    .format(new Date(Date.UTC(2000, Number(month) - 1, 1)))
    .replace(".", "");
  if (precision !== "day") return [name, year];
  // Lithuanian abbreviates months as numbers and puts them first.
  return [/^\d+$/.test(name) ? `${name}-${day}` : `${Number(day)} ${name}`, year];
}

/** The admission sticker. Decorative: the date is always written out next to it. */
export function Sticker({ id, date, large }: { id: Qid; date: FuzzyDate; large?: boolean }) {
  const { lang, library } = useApp();
  const [top, bottom] = stickerText(date, yearsOf(library?.exhibitions.get(id), useToday()), lang);
  return (
    <span
      className={`sticker ${stickerColor(id)} ${large ? "large" : ""} ${bottom.length > 4 ? "long" : ""}`}
      aria-hidden="true"
    >
      {top && <span>{top}</span>}
      <strong>{bottom}</strong>
    </span>
  );
}

/** Links to the visited exhibitions. The date and the museum come first: they answer "where was that?". */
export function VisitLinks({ visits }: { visits: Visit[] }) {
  const { t, library, format } = useApp();
  const today = useToday();
  return (
    <ul>
      {visits.map((visit) => {
        const { title, venue, date: written } = format.visit(visit, library);
        const date = visit.date.value === today ? t.common.today : written;
        // A forgotten date answers little, so the museum leads and the period follows.
        const forgotten = visit.date.value === null && venue;
        return (
          <li key={visit.id}>
            <a className="row" href={paths.exhibition(visit.exhibitionId)}>
              <Sticker id={visit.exhibitionId} date={visit.date} />
              <span className="row-text">
                <span className="row-title">{forgotten ? venue : format.list([date, venue])}</span>
                <span>{title}</span>
                {forgotten && <span className="muted">{date}</span>}
              </span>
              <CaretRightIcon size={20} aria-hidden="true" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/** Leads to the work's page. The whole entry can be tapped, see `.to-work`. */
export function WorkLink({ work }: { work: Named }) {
  const { format } = useApp();
  return <a className="to-work" href={paths.work(work.id)}>{format.name(work)}</a>;
}

/** A work looks the same in every list. As a tile it hangs in a gallery; without a picture it becomes a wall label. */
export function WorkItem({ work, creators, picture, collections, tile, heading: Title = "h3" }: {
  work: Pick<Work, "id" | "labels" | "inception"> & Partial<Work>;
  /** Null if the page or card already names the artist. */
  creators: Map<Qid, Creator> | Creator[] | null;
  picture?: Picture | null;
  collections?: boolean;
  tile?: boolean;
  heading?: "h3" | "h4";
}) {
  const { format } = useApp();
  const details = format.list([creators && format.creators(work.creatorIds ?? [], creators), format.inception(work.inception)]);
  return (
    <li className={tile ? "tile" : "work"}>
      <CreditedPicture picture={picture} alt={format.name(work)}>
        <Title><WorkLink work={work} /></Title>
        {details && <p>{details}</p>}
        {collections && work.collections && work.collections.length > 0 && <p className="muted">{format.names(work.collections)}</p>}
      </CreditedPicture>
    </li>
  );
}

export function EditButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { t } = useApp();
  return (
    <Button className="icon-button" aria-label={`${t.history.edit}: ${label}`} onPress={onPress}>
      <PencilSimpleIcon size={22} aria-hidden="true" />
    </Button>
  );
}

/** Leads to a place, or to choosing from its exhibitions. */
export function PlaceRow({ href, title, detail, end, icon }: {
  href: string;
  title: string;
  detail?: string | null;
  end?: ReactNode;
  icon?: boolean;
}) {
  return (
    <a className="row" href={href}>
      {icon && <MapPinIcon size={24} aria-hidden="true" />}
      <span className="row-text">
        <span className="row-title">{title}</span>
        {detail && <span className="muted">{detail}</span>}
      </span>
      {end}
      <CaretRightIcon size={20} aria-hidden="true" />
    </a>
  );
}

/** Ends the start of a list that has its own page. */
export function ShowAll({ href, count, title }: { href: string; count: number; title: string }) {
  const { t } = useApp();
  const label = t.discover.showAll(count);
  return (
    <a className="row show-all" href={href} aria-label={`${label}: ${title}`}>
      <span className="row-title">{label}</span>
      <CaretRightIcon size={20} aria-hidden="true" />
    </a>
  );
}

export function ExhibitionRow({ exhibition, at, end, country, venueNote, reason, action, onOpen }: {
  exhibition: ExhibitionBase;
  /** The museum whose page this is; its name is not repeated. */
  at?: Qid;
  end?: ReactNode;
  /** For lists that span the world. */
  country?: string | null;
  /** Follows the museum's name. */
  venueNote?: string | null;
  /** Why it is recommended. */
  reason?: ReactNode;
  /** A button next to the link. */
  action?: ReactNode;
  onOpen?: (exhibition: ExhibitionBase) => void;
}) {
  const { library, format, t } = useApp();
  const visit = library?.visits.find(({ exhibitionId }) => exhibitionId === exhibition.id);
  const today = useToday();
  const running = phaseOf(exhibition, today) === "running";
  const soon = running && endsWithin(exhibition, ENDS_SOON_DAYS, today);
  const period = soon ? t.exhibitions.endsSoon(format.date(exhibition.end))
    : running ? format.ends(exhibition.end) : format.period(exhibition.start, exhibition.end);
  const onlyHere = exhibition.venues.length === 1 && exhibition.venues[0]?.id === at;
  return (
    <li className={action ? "visit" : undefined}>
      <a className="row" href={paths.exhibition(exhibition.id)} onClick={() => onOpen?.(exhibition)}>
        <span className="row-text">
          <span className="row-title">{format.name(exhibition)}</span>
          {reason && <span className="reason">{reason}</span>}
          {!onlyHere && (
            <span>
              {format.list([exhibition.venues.length ? format.names(exhibition.venues) : t.common.unknownVenue, country])}
              {venueNote && <> <span className="venue-note">({venueNote})</span></>}
            </span>
          )}
          {period && <span className={soon ? "soon" : "muted"}>{period}</span>}
          {visit && <span className="visually-hidden">{t.exhibitions.visited}</span>}
        </span>
        {end}
        {visit ? (
          <Sticker id={exhibition.id} date={visit.date} />
        ) : (
          // Two arrows side by side would be confusing, and narrow phones need the room.
          !action && <CaretRightIcon size={20} aria-hidden="true" />
        )}
      </a>
      {action}
    </li>
  );
}

/** Leads to the artist's page. "Anonymous" has none. */
export function ArtistRow({ artist }: { artist: Named }) {
  const { format } = useApp();
  const name = <span className="row-title">{format.name(artist)}</span>;
  return isIdentifiable(artist.id)
    ? <a className="row" href={paths.artist(artist.id)}>{name}<CaretRightIcon size={20} aria-hidden="true" /></a>
    : <span className="row">{name}</span>;
}

/** Many names in little space, for lists where only the name counts. */
export function ArtistTag({ artist, workCount }: { artist: Named; workCount?: number }) {
  const { t, lang, format } = useApp();
  const name = (
    <>
      {format.name(artist)}
      {workCount ? (
        <>
          {" "}<span className="count" aria-hidden="true">{workCount.toLocaleString(localeOf(lang))}</span>
          <span className="visually-hidden">({t.exhibition.worksRecorded(workCount)})</span>
        </>
      ) : null}
    </>
  );
  return <li>{isIdentifiable(artist.id) ? <a className="tag" href={paths.artist(artist.id)}>{name}</a> : <span className="tag">{name}</span>}</li>;
}

function BackButton() {
  const { t } = useApp();
  return (
    <Button
      className="back"
      onPress={() => (history.length > 1 ? history.back() : location.assign(paths.home))}
    >
      <ArrowLeftIcon size={20} aria-hidden="true" /> {t.exhibition.back}
    </Button>
  );
}

export function ExternalLink({ href, hrefLang, children }: { href: string; hrefLang?: string; children: ReactNode }) {
  return (
    <a className="external" href={href} hrefLang={hrefLang} target="_blank" rel="noreferrer">
      {children}<ArrowSquareOutIcon size={18} aria-hidden="true" />
    </a>
  );
}

/** Where the data comes from, how old it is, and a way to refresh it. */
export function SourceFoot({ id, updatedAt, running, onReload, children }: {
  /** Left out if the page is about more than one entry. */
  id?: Qid;
  updatedAt: string | null | undefined;
  running: boolean;
  onReload: () => void;
  children?: ReactNode;
}) {
  const { t, format } = useApp();
  return (
    <footer className="source">
      {children}
      <p className="muted" role="status">
        {running ? t.exhibition.updating : updatedAt && t.exhibition.lastUpdated(format.timestamp(updatedAt))}
      </p>
      <div className="actions">
        <Button className="button small" isDisabled={running} onPress={onReload}>{t.exhibition.reload}</Button>
        {id && <ExternalLink href={WIKIDATA_ENTITY_URL + id}>{t.exhibition.openWikidata}</ExternalLink>}
      </div>
    </footer>
  );
}

/** What is recorded about an exhibition or a work, laid out like a museum label. */
export function About({ title, description, facts, children }: {
  title: string;
  description?: string | null;
  facts: { label: string; text: string | null | undefined | false }[];
  children?: ReactNode;
}) {
  const known = facts.filter(({ text }) => text);
  if (!description && known.length === 0 && !children) return null;
  return (
    <section>
      <SectionTitle>{title}</SectionTitle>
      {description && <p>{description}</p>}
      {known.length > 0 && (
        <dl>{known.map(({ label, text }) => <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl>
      )}
      {children}
    </section>
  );
}

/** Links to the official page and Wikipedia, as far as they are recorded. */
export function InfoLinks({ info, website }: { info: Info; website?: string }) {
  const { t, lang } = useApp();
  const article = [lang, "en" as const, ...LANGUAGES].find((code) => info.wikipedia[code]);
  const more = info.website ? null : info.describedAt;
  if (!info.website && !more && !article) return null;
  return (
    <p className="links">
      {info.website && <ExternalLink href={info.website}>{website ?? t.links.website}</ExternalLink>}
      {more && (
        <ExternalLink href={more}>{t.links.moreAt(new URL(more).hostname.replace(/^www\./, ""))}</ExternalLink>
      )}
      {article && (
        <ExternalLink href={info.wikipedia[article]!} hrefLang={article}>
          {article === lang ? "Wikipedia" : `Wikipedia (${messages[article].languageName})`}
        </ExternalLink>
      )}
    </p>
  );
}

/** Whoever wants more than the start of a list should not have to tap often. */
const MORE_AT_ONCE = 20;

/** How far lists were opened, so that "back" finds the page as it was left. */
const opened = new Map<string, number>();

/** Long lists start short and grow on demand. */
export function MoreList<T>({ items, name, step = 30, className, children }: {
  items: T[];
  /** Unique on its page. Without it, the list starts short again after "back". */
  name?: string;
  step?: number;
  className?: string;
  children: (item: T) => ReactNode;
}) {
  const { t } = useApp();
  const [key] = useState(() => name && `${location.hash} ${name}`);
  const [limit, setLimit] = useState((key && opened.get(key)) || step);
  // One or two more take no more space than the button would.
  const shown = items.length - limit <= 2 ? items.length : limit;
  const rest = items.length - shown;
  const next = Math.max(step, MORE_AT_ONCE);
  const list = useRef<HTMLUListElement>(null);
  const firstNew = useRef<number | null>(null);
  const showMore = () => {
    if (key) opened.set(key, limit + next);
    firstNew.current = shown;
    setLimit(limit + next);
  };
  // The button moves away or disappears, so the focus continues at the first new entry.
  useEffect(() => {
    const entry = firstNew.current === null ? null : list.current?.children[firstNew.current];
    firstNew.current = null;
    if (!(entry instanceof HTMLElement)) return;
    const target = entry.querySelector<HTMLElement>("a, button") ?? entry;
    if (target === entry) entry.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, [limit]);
  return (
    <>
      <ul className={className} ref={list}>{items.slice(0, shown).map(children)}</ul>
      {rest > 0 && (
        <Button className="button quiet more" onPress={showMore}>
          {t.common.showMore(Math.min(rest, next))}
        </Button>
      )}
    </>
  );
}

export function Notice({ children, onRetry, tone = "info" }: {
  children: ReactNode;
  onRetry?: () => void;
  tone?: "info" | "error";
}) {
  const { t } = useApp();
  return (
    <div className={`notice ${tone}`} role={tone === "error" ? "alert" : "status"}>
      {tone === "error" && <WarningCircleIcon size={24} weight="fill" aria-hidden="true" />}
      <div>
        <p>{children}</p>
        {onRetry && <Button className="button small" onPress={onRetry}>{t.common.retry}</Button>}
      </div>
    </div>
  );
}

export const Loading = ({ children }: { children?: ReactNode }) => {
  const { t } = useApp();
  return <p className="loading" role="status">{children ?? t.common.loading}</p>;
};

export function SearchInput({ label, placeholder, value, onChange, onSubmit, big, autoFocus }: {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  big?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <SearchField
      className={big ? "search big" : "search"}
      value={value}
      onChange={onChange}
      onSubmit={onSubmit}
      autoFocus={autoFocus}
    >
      <Label>{label}</Label>
      <div className="search-box">
        <Input placeholder={placeholder} autoComplete="off" autoCorrect="off" spellCheck="false" enterKeyHint="search" />
        <Button className="icon-button clear"><XIcon size={20} aria-hidden="true" /></Button>
      </div>
    </SearchField>
  );
}

export function Sheet({ title, isOpen, onClose, alert, children }: {
  title: string;
  isOpen: boolean;
  onClose: () => void;
  alert?: boolean;
  children: ReactNode;
}) {
  const { t } = useApp();
  return (
    <ModalOverlay
      className="overlay"
      isOpen={isOpen}
      onOpenChange={(open) => !open && onClose()}
      isDismissable={!alert}
    >
      <Modal className="sheet">
        <Dialog role={alert ? "alertdialog" : "dialog"}>
          <header>
            <Heading slot="title">{title}</Heading>
            <Button className="icon-button" onPress={onClose} aria-label={t.common.close}>
              <XIcon size={22} aria-hidden="true" />
            </Button>
          </header>
          {children}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

export function Confirm({ title, text, isOpen, onClose, onConfirm }: {
  title: string;
  text: string;
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useApp();
  return (
    <Sheet title={title} isOpen={isOpen} onClose={onClose} alert>
      <p>{text}</p>
      <div className="actions end">
        <Button className="button quiet" autoFocus onPress={onClose}>{t.common.cancel}</Button>
        <Button className="button danger" onPress={() => { onConfirm(); onClose(); }}>{t.common.delete}</Button>
      </div>
    </Sheet>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <span className="sticker large blank" aria-hidden="true"><strong>?</strong></span>
      {children}
    </div>
  );
}
