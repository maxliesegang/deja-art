/** Polish, Ukrainian and Russian need three forms: 1 работа, 2 работы, 5 работ. Ukrainian and Russian use the first for 21 as well. */
export function counter(lang: "pl" | "uk" | "ru") {
  const rules = new Intl.PluralRules(lang);
  return (count: number, one: string, few: string, many: string) => {
    const rule = rules.select(count);
    return `${count} ${rule === "one" ? one : rule === "few" ? few : many}`;
  };
}

/** Centuries are written in Roman numerals. */
export function roman(value: number): string {
  let rest = value;
  let text = "";
  for (const [size, letters] of [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const) {
    while (rest >= size) {
      text += letters;
      rest -= size;
    }
  }
  return text;
}
