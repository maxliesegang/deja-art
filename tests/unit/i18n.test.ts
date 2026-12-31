import { expect, it } from "vitest";
import { usefulDescription } from "../../src/domain/description";
import { formatFuzzyDate } from "../../src/domain/fuzzyDate";
import { pickLabel } from "../../src/domain/labels";
import { splitQuery } from "../../src/domain/query";
import { normalize } from "../../src/domain/text";
import { detectLanguage, messages } from "../../src/i18n";
import { infoQuery, labelsQuery, sanitizeSearch } from "../../src/wikidata/queries";
import { date } from "./fixtures";

it("recognises the device's language", () => {
  expect(detectLanguage(["ar-EG", "en"])).toBe("ar");
  expect(detectLanguage(["nl", "tr-TR"])).toBe("tr");
});

it("finds Turkish and Arabic names however they are typed", () => {
  expect(normalize("İSTANBUL Işık")).toBe("istanbul isik");
  expect(sanitizeSearch("İstanbul")).toBe("istanbul");
  expect(normalize("أحمد")).toBe(normalize("احمد"));
  expect(normalize("مدرسة")).toBe(normalize("مدرسه"));
  expect(normalize("مُتْحَف")).toBe(normalize("متحـف"));
});

it("understands the words around a name", () => {
  expect(splitQuery("متحف اللوفر في باريس")).toMatchObject({ distinctive: ["اللوفر", "باريس"], place: "باريس" });
  expect(splitQuery("pera müzesi").distinctive).toEqual(["pera"]);
  expect(usefulDescription("Almanya'da bir sanat sergisi", [])).toBeNull();
  expect(usefulDescription("معرض فني في ألمانيا", [])).toBeNull();
});

it("uses the right word forms", () => {
  expect([1910, 1920, 1960, 1980, 1990, 2000].map(messages.tr.common.decade))
    .toEqual(["1910'lar", "1920'ler", "1960'lar", "1980'ler", "1990'lar", "2000'ler"]);
  expect([0, 1, 2, 3, 11, 100].map(messages.ar.exhibitions.filter).map((text) => text.replace("التصفية ضمن ", "")))
    .toEqual(["0 معرض", "معرض واحد", "معرضين", "3 معارض", "11 معرضًا", "100 معرض"]);
});

it("writes dates with the digits used elsewhere", () => {
  expect(formatFuzzyDate(date("2026-03-14"), "ar")).toBe("14 مارس 2026");
  expect(formatFuzzyDate(date("2026-03-14"), "tr")).toBe("14 Mart 2026");
});

it("asks Wikidata for every language and falls back to English", () => {
  expect(labelsQuery(["Q1"])).toContain('"pl", "lt", "uk", "ru", "tr", "ar", "mul"');
  expect(infoQuery(["Q1"])).toContain("<https://ar.wikipedia.org/>");
  expect(pickLabel({ de: "Titel", en: "Title" }, "ar")).toBe("Title");
});

it("counts and names decades in Polish, Ukrainian and Russian", () => {
  const { pl, uk, ru } = messages;
  expect([1, 2, 5, 21, 22].map(pl.nearby.count)).toEqual(["1 wystawa", "2 wystawy", "5 wystaw", "21 wystaw", "22 wystawy"]);
  expect([1, 2, 5, 11, 21].map(uk.nearby.count)).toEqual(["1 виставка", "2 виставки", "5 виставок", "11 виставок", "21 виставка"]);
  expect([1, 2, 5, 11, 21].map(ru.nearby.count)).toEqual(["1 выставка", "2 выставки", "5 выставок", "11 выставок", "21 выставка"]);
  expect([1900, 1920].map(pl.common.decade)).toEqual(["lata 1900–1909", "lata 20. XX w."]);
  expect([1920, 1940, 2000].map(uk.common.decade)).toEqual(["1920-ті", "1940-ві", "2000-ні"]);
  expect([4, 9, 19, 21].map(ru.common.century)).toEqual(["IV век", "IX век", "XIX век", "XXI век"]);
});

it("understands Slavic searches and descriptions", () => {
  expect(splitQuery("музей в москва")).toMatchObject({ distinctive: ["москва"], place: "москва" });
  expect(splitQuery("національний музей у київ")).toMatchObject({ distinctive: ["національний", "київ"], place: "київ" });
  expect(splitQuery("muzeum sztuki w łodzi")).toMatchObject({ distinctive: ["łodzi"], place: "łodzi" });
  expect(normalize("Ґалаґан Семён")).toBe(normalize("Галаган Семен"));
  for (const text of ["wystawa sztuki w Niemczech", "мистецька виставка у музеї", "художественная выставка в Германии"]) {
    expect(usefulDescription(text, [])).toBeNull();
  }
});

it("speaks and understands Lithuanian", () => {
  const { lt } = messages;
  expect([1, 2, 10, 11, 21, 22].map(lt.nearby.count))
    .toEqual(["1 paroda", "2 parodos", "10 parodų", "11 parodų", "21 paroda", "22 parodos"]);
  expect([1900, 1920].map(lt.common.decade)).toEqual(["XX a. 1-asis dešimtmetis", "XX a. 3-iasis dešimtmetis"]);
  expect(splitQuery("dailės muziejus vilnius").distinctive).toEqual(["vilnius"]);
  expect(usefulDescription("dailės paroda Vokietijoje", [])).toBeNull();
});
