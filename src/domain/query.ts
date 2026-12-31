import { normalize, tokenize } from "./text";

/** Small words people type but Wikidata entries rarely contain; the full text search demands every word. */
const FILLER = new Set(
  `in im am at an der die das dem den des the of on a i en et y e und and le la les l du de d da di del della
   al au aux el los las il lo gli nel nella pa til og ve ile في من و w we z ze na do od у в во з із на та і и до від с со от ir is su`.split(/\s+/),
);
/** They say what kind of place it is, not which one. Written as `normalize` leaves them: "музей" becomes "музеи". */
const GENERIC = new Set(
  `museum museums musee musees museo musei museu museet galerie galerien gallery galleries galleria galeria
   kunst kunsthalle kunstmuseum kunstverein art arts arte ausstellung exhibition exposition mostra exposicion
   muze muzesi galerisi sanat sergi sergisi متحف المتحف معرض المعرض جاليري غاليري فن الفن فنون الفنون للفنون
   muzeum muzea galerii sztuka sztuki wystawa музеи музею галерея галереи галереі мистецтво мистецтва мистецтв виставка
   muziejus muziejuje galerija galerijoje menas meno daile dailes paroda
   искусство искусства искусств выставка`.split(/\s+/),
);
const PLACE_PREPOSITIONS = new Set(["in", "i", "en", "à", "w", "we", "у", "в", "во", "في"]);
const MAX_WORDS = 4;

export interface QueryParts {
  /** Without filler words, unless there is nothing else. */
  words: string[];
  /** The words that tell one entry from another. */
  distinctive: string[];
  /** The distinctive words before "in …", or all of them. */
  subject: string[];
  /** What follows "in": "museum in new york" -> "new york". */
  place: string | null;
}

/** Expects lower case words separated by single spaces. */
export function splitQuery(text: string): QueryParts {
  const all = text.split(" ").filter(Boolean);
  const without = (words: string[], set: Set<string>) => {
    const rest = words.filter((word) => !set.has(normalize(word)));
    return rest.length > 0 ? rest : words;
  };
  const words = without(all, FILLER);
  const distinctive = without(words, GENERIC).slice(0, MAX_WORDS);
  const at = all.findLastIndex((word) => PLACE_PREPOSITIONS.has(word));
  const place = at > 0 && at < all.length - 1 ? all.slice(at + 1) : null;
  const before = distinctive.filter((word) => !place?.includes(word));
  return { words, distinctive, subject: before.length > 0 ? before : distinctive, place: place?.join(" ") ?? null };
}

/** Number of typing errors between two words; swapped neighbours count as one. */
export function editDistance(a: string, b: string): number {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let cost = Math.min(rows[i - 1]![j]! + 1, row[j - 1]! + 1, rows[i - 1]![j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cost = Math.min(cost, rows[i - 2]![j - 2]! + 1);
      }
      row.push(cost);
    }
    rows.push(row);
  }
  return rows[a.length]![b.length]!;
}

const allowedErrors = (word: string) => (word.length < 4 ? 0 : word.length < 8 ? 1 : 2);

/** How many words turn up in one of the names, and with how many typing errors in total. */
export function similarity(words: string[], names: string[]): { matched: number; errors: number } {
  const wanted = words.flatMap(tokenize);
  let best = { matched: 0, errors: 0 };
  for (const name of names) {
    const tokens = tokenize(name);
    const found = wanted
      .map((word) => ({ word, errors: Math.min(...tokens.map((token) => editDistance(word, token))) }))
      .filter(({ word, errors }) => errors <= allowedErrors(word));
    const next = { matched: found.length, errors: found.reduce((sum, { errors }) => sum + errors, 0) };
    if (next.matched > best.matched || (next.matched === best.matched && next.errors < best.errors)) best = next;
  }
  return best;
}
