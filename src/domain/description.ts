import { tokenize } from "./text";

/** Words that say nothing beyond "this is an exhibition". */
const FILLER = new Set(tokenize(`
  ausstellung kunstausstellung sonderausstellung einzelausstellung gruppenausstellung wechselausstellung veranstaltung
  museum galerie kunst jahr deutschland im in der die das des dem den ein eine einer von vom zu zur zum am an aus bei und mit fur uber
  exhibition exhibit art temporary special solo group event gallery held germany year a an the of at from to and by on for
  exposition exposee temporaire artistique evenement musee allemagne au aux d l la le les de du des en et un une dans
  mostra esposizione arte temporanea museo germania evento al alla allo del della dello di da presso nel nella e il lo
  exposicion exposiciones artistica temporal alemania evento el los las y con por
`));

/**
 * Most exhibitions are merely described as "art exhibition", often plus the venue.
 * Returns the description only if it adds at least two words to what is already on screen.
 */
export function usefulDescription(description: string | undefined, shown: string[]): string | null {
  if (!description) return null;
  const known = new Set(tokenize(shown.join(" ")));
  const added = new Set(
    tokenize(description).filter((token) => !FILLER.has(token) && !known.has(token) && !/^\d+$/.test(token)),
  );
  return added.size >= 2 ? description : null;
}
