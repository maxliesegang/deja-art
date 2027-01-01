const SPECIAL: Record<string, string> = {
  ß: "ss", æ: "ae", œ: "oe", ø: "o", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i", ґ: "г",
  // Often typed without the dots, or stretched.
  ة: "ه", ى: "ي", ـ: "",
};

/** Lower case, no accents, punctuation as spaces: "Cézanne, Paul" -> "cezanne paul". */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[ßæœøłđðþıґةىـ]/g, (char) => SPECIAL[char] ?? char)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function tokenize(text: string): string[] {
  return normalize(text).split(" ").filter(Boolean);
}

/** "Fantastische Frauen. Surreale Welten von …" is recognised by its beginning. Very short ones, like "18. …", are no title. */
export const withoutSubtitle = (title: string): string => /^(.{8,}?)(?:[.:]| [–—])\s/u.exec(title)?.[1]?.trim() ?? title;
