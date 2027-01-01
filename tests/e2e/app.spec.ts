import { readFile } from "node:fs/promises";
import { expect, test as base, type Page } from "@playwright/test";
import { mockWikidata } from "./wikidata";

const test = base.extend<{ wikidata: Awaited<ReturnType<typeof mockWikidata>> }>({
  wikidata: [async ({ context }, use) => {
    const state = await mockWikidata(context);
    await use(state);
    expect([...state.hosts].filter((host) => !["localhost:4180", "query-next.wikidata.org", "www.wikidata.org", "commons.wikimedia.org", "thumb.wikimedia.org"].includes(host))).toEqual([]);
  }, { auto: true }],
});

const tab = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("link", { name, exact: true }).click();
const savedVisit = (page: Page) => page.getByRole("heading", { name: "Dein Besuch" });

/** Records a visit in a past year, so that dates are predictable. */
async function addVisit(page: Page, id: string, year: string) {
  await page.goto(`#/exhibitions/${id}`);
  await expect(page.getByText("Zuletzt aktualisiert").filter({ visible: true })).toBeVisible();
  await page.getByRole("button", { name: "Da war ich", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Jahr", { exact: true }).first().click();
  await dialog.getByRole("textbox", { name: "Jahr" }).fill(year);
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(savedVisit(page)).toBeVisible();
}
const searchFor = async (page: Page, text: string) => {
  await page.goto("#/");
  await page.getByLabel("Name oder Titel vom Schild").fill(text);
};

const findExhibitions = async (page: Page, text: string) => {
  await page.goto("#/exhibitions");
  await page.getByLabel("Titel, Name, Museum oder Stadt").fill(text);
  await page.getByRole("button", { name: "Suchen", exact: true }).click();
};

test("find an exhibition and save today's visit with two taps", async ({ page }) => {
  await findExhibitions(page, "Farbe");
  await page.getByRole("link", { name: /Farbe im Test/ }).click();
  await page.getByRole("button", { name: "Da war ich", exact: true }).click();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(savedVisit(page)).toBeVisible();
  const today = new Intl.DateTimeFormat("de", { dateStyle: "long", timeZone: "Europe/Berlin" }).format(new Date());
  await tab(page, "Besuche");
  await expect(page.getByRole("main").getByText(today)).toBeVisible();
});

test("search covers all four kinds of result", async ({ page }) => {
  await addVisit(page, "Q100", "2021");
  await addVisit(page, "Q101", "2019");

  await searchFor(page, "carre BLEU");
  const work = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Blaues Quadrat" }) }).first();
  await expect(work).toContainText("Zoé Prüfer");
  await expect(work).toContainText("Vermutlich gesehen:");
  await expect(work).toContainText("2021, Testmuseum");
  await expect(work).toContainText("Farbe im Test");
  await expect(work).toContainText("2019, Zweites Haus");
  await expect(work).toContainText("Licht en Test");

  await searchFor(page, "zoe prufer");
  await expect(page.getByText("2 erfasste Werke aus deinen Besuchen")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Roter Kreis" })).toBeVisible();

  await searchFor(page, "Ohnewerk");
  await expect(page.getByText("War in dieser Ausstellung vertreten. Einzelne Werke sind noch nicht erfasst.")).toBeVisible();

  await searchFor(page, "Rembrandt");
  await expect(page.getByRole("paragraph").filter({ hasText: "In deinen Besuchen nicht gefunden. Vielleicht fehlt das Werk noch in Wikidata." }).last()).toBeVisible();
});

test("exhibition page shows overlaps with other visits only", async ({ page }) => {
  await addVisit(page, "Q100", "2021");
  await expect(page.getByRole("heading", { name: "Kennst du vermutlich schon" })).toHaveCount(0);
  await page.goto("#/exhibitions/Q101");
  const section = page.locator("section").filter({ has: page.getByRole("heading", { name: "Kennst du vermutlich schon" }) });
  await expect(section.getByRole("heading", { name: "Blaues Quadrat" })).toBeVisible();
  await expect(section.getByRole("heading", { name: "Zoé Prüfer" })).toBeVisible();
  await expect(section.getByText("2021, Testmuseum").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Erfasste Werke 1" })).toBeVisible();
});

test("exhibition without works says so and links to Wikidata", async ({ page }) => {
  await page.goto("#/exhibitions/Q102");
  await expect(page.getByText("noch keine Werke erfasst")).toBeVisible();
  await expect(page.getByRole("link", { name: "Eintrag in Wikidata ansehen" })).toHaveAttribute("href", "https://www.wikidata.org/wiki/Q102");
});

test("a gap in the data leads to an explanation and then to the entry", async ({ page }) => {
  await page.goto("#/exhibitions/Q102");
  const ask = page.getByRole("button", { name: "Weißt du mehr?" });
  await ask.click();
  const dialog = page.getByRole("dialog", { name: "Weißt du mehr?" });
  await expect(dialog.getByText("P10661")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "In Wikidata ergänzen" }))
    .toHaveAttribute("href", "https://www.wikidata.org/wiki/Q102?uselang=de");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(ask).toBeFocused();
});

test("touring exhibition asks where you were", async ({ page }) => {
  await page.goto("#/exhibitions/Q103");
  await page.getByRole("button", { name: "Da war ich", exact: true }).click();
  await page.getByText("Weiß ich nicht mehr").first().click();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("alert")).toHaveText("Bitte wähle aus, wo du warst.");
  await page.getByRole("dialog").getByText("Zweites Haus").click();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Irgendwann während der Laufzeit, Zweites Haus")).toBeVisible();
  // Elsewhere, the period of the exhibition stands in for the forgotten date.
  await tab(page, "Besuche");
  await expect(page.locator(".history .muted")).toHaveText("Laufzeit: Jan.–Dez. 2017");
});

test("a past exhibition suggests its year, and the visit can be edited on its page", async ({ page }) => {
  await page.goto("#/exhibitions/Q101");
  await page.getByRole("button", { name: "Da war ich", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Jahr" })).toHaveValue("2019");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(savedVisit(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Da war ich", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /Bearbeiten/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Löschen" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByRole("button", { name: "Da war ich", exact: true })).toBeVisible();
});

test("works seen on the same visit share one entry", async ({ page }) => {
  await addVisit(page, "Q100", "2021");
  await searchFor(page, "zoe prufer");
  await expect(page.getByRole("heading", { name: "Roter Kreis" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Blaues Quadrat" })).toBeVisible();
  await expect(page.getByText("2021, Testmuseum")).toHaveCount(1);
});

test("change and delete a visit", async ({ page }) => {
  await addVisit(page, "Q100", "2021");
  await tab(page, "Besuche");
  await page.getByRole("button", { name: /Bearbeiten/ }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Jahr" }).fill("2022");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.locator(".history .muted")).toHaveText("2022");
  await page.getByRole("button", { name: /Bearbeiten/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Löschen" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByText("Hier erscheinen deine Besuche.")).toBeVisible();
});

test("export, delete everything, import twice", async ({ page, isMobile }) => {
  expect(isMobile).toBe(true);
  // Phones would open the share sheet, which cannot be automated.
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "canShare", { value: undefined }));
  await page.goto("./");
  await addVisit(page, "Q100", "2021");
  await addVisit(page, "Q101", "2019");
  await tab(page, "Besuche");
  const before = await page.locator(".history").innerText();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportieren" }).click();
  const file = await (await downloading).path();
  expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({ version: 1 });

  await tab(page, "Mehr");
  await page.getByRole("button", { name: "Alles löschen" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByText("Alle Daten gelöscht.")).toBeVisible();

  await tab(page, "Besuche");
  const upload = async () => page.locator('input[type="file"]').setInputFiles({
    name: "visits.json", mimeType: "application/json", buffer: await readFile(file),
  });
  await upload();
  await expect(page.getByText("2 Besuche importiert.")).toBeVisible();
  await expect.poll(() => page.locator(".history").innerText()).toBe(before);
  await upload();
  await expect(page.getByText("0 Besuche importiert, 2 schon vorhanden.")).toBeVisible();
  expect(await page.locator(".history").innerText()).toBe(before);

  await searchFor(page, "Blaues Quadrat");
  await expect(page.getByText("2021, Testmuseum")).toBeVisible();
});

test("works offline, even after a restart", async ({ page, context, browserName }) => {
  test.skip(browserName === "webkit", "Playwright cannot serve WebKit from a service worker while offline");
  await page.goto("./");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await addVisit(page, "Q100", "2021");
  await page.goto("#/cities/Q900");
  await expect(page.getByRole("link", { name: /Farbe im Test/ })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "Du bist offline" })).toBeVisible();
  await page.getByRole("link", { name: /Farbe im Test/ }).click();
  await expect(page.getByRole("heading", { name: "Erfasste Werke 2" })).toBeVisible();
  await tab(page, "Besuche");
  await expect(page.getByRole("link", { name: "Farbe im Test" })).toBeVisible();
  await searchFor(page, "Blaues Quadrat");
  await expect(page.getByText("2021, Testmuseum")).toBeVisible();
});

test("stays usable while Wikidata is down", async ({ page, wikidata }) => {
  await addVisit(page, "Q100", "2021");
  wikidata.down = true;
  await page.getByRole("button", { name: "Neu laden" }).click();
  await expect(page.getByRole("alert")).toContainText("Wikidata hat gerade ein Problem");
  await expect(page.getByRole("heading", { name: "Erfasste Werke 2" })).toBeVisible();
  await searchFor(page, "Blaues Quadrat");
  await expect(page.getByText("2021, Testmuseum")).toBeVisible();
});

test("explains an outage on first start and recovers", async ({ page, wikidata }) => {
  wikidata.down = true;
  await findExhibitions(page, "Farbe");
  await expect(page.getByRole("alert")).toContainText("Wikidata hat gerade ein Problem");
  wikidata.down = false;
  await page.getByRole("button", { name: "Noch mal versuchen" }).click();
  await expect(page.getByRole("link", { name: /Farbe im Test/ })).toBeVisible();
});

test("one search field finds titles and names, and keeps its results", async ({ page }) => {
  await findExhibitions(page, "Zoe");
  await expect(page.getByRole("heading", { name: "Weitere Treffer" })).toBeVisible();
  await page.getByRole("link", { name: /Licht en Test/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Licht en Test" })).toBeVisible();
  await page.getByRole("button", { name: "Zurück", exact: true }).click();
  await expect(page.getByRole("link", { name: /Licht en Test/ })).toBeVisible();
  await findExhibitions(page, "Gibtsnicht");
  await expect(page.getByText("Nichts zu „Gibtsnicht“ gefunden.").last()).toBeVisible();
});

test("a misspelt museum with extra words is still found", async ({ page }) => {
  await findExhibitions(page, "Tesmuseum in Nirgendwo");
  await expect(page.getByText("Kein genauer Treffer")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Testmuseum/ })).toBeVisible();
});

test("a city is a search result and becomes a shortcut", async ({ page, wikidata }) => {
  await page.goto("#/exhibitions");
  await expect(page.getByRole("link", { name: "In meiner Nähe" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Zuletzt geöffnete Städte" })).toHaveCount(0);
  expect(wikidata.queries).toEqual([]);

  await findExhibitions(page, "Teststadt");
  await page.getByRole("link", { name: /Alle Ausstellungen in Teststadt/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ausstellungen in Teststadt" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Läuft gerade 1", "Vergangen 2"]);

  await page.goto("#/exhibitions");
  await page.reload();
  await page.getByRole("link", { name: "Teststadt" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ausstellungen in Teststadt" })).toBeVisible();
});

test("a museum shows its links and exhibitions", async ({ page }) => {
  await findExhibitions(page, "Testmuseum");
  await page.getByRole("link", { name: /Testmuseum 3 Ausstellungen/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Testmuseum" })).toBeVisible();
  await expect(page.getByText("erfundenes Museum")).toBeVisible();
  await expect(page.getByRole("link", { name: "Website" })).toHaveAttribute("href", "https://www.testmuseum.example/");
  await expect(page.getByRole("link", { name: "Wikipedia (English)" })).toHaveAttribute("href", "https://en.wikipedia.org/wiki/Testmuseum");
  await expect(page.getByRole("link", { name: /Farbe im Test/ })).toBeVisible();
});

test("a museum also lists what it shows elsewhere, and the place stays clear", async ({ page }) => {
  await page.goto("#/museums/Q200");
  const elsewhere = page.getByRole("link", { name: /Etwas ganz anderes/ });
  await expect(elsewhere).toContainText("Zweites Haus");
  await elsewhere.click();
  await expect(page.getByRole("link", { name: "Zweites Haus", exact: true })).toBeVisible();
  await expect(page.getByText("Veranstaltet von Testmuseum")).toBeVisible();
  // Not repeated where the organiser is the venue.
  await page.goto("#/exhibitions/Q100");
  await expect(page.getByRole("heading", { name: "Erfasste Werke 2" })).toBeVisible();
  await expect(page.getByText("Veranstaltet von")).toHaveCount(0);
});

test("exhibition shows background only where it adds something", async ({ page }) => {
  await page.goto("#/exhibitions/Q100");
  await expect(page.getByRole("link", { name: "Mehr auf testmuseum.example" })).toHaveAttribute("href", "https://www.testmuseum.example/farbe");
  await expect(page.getByText("Farbenlehre")).toBeVisible();
  await expect(page.getByText("Kunstausstellung im Testmuseum")).toHaveCount(0);
  await page.getByRole("link", { name: "Testmuseum", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Testmuseum" })).toBeVisible();
  await page.goto("#/exhibitions/Q101");
  await expect(page.getByText("Ausstellung über Licht und erfundene Farben")).toBeVisible();
});

test("artist page separates own visits from the rest of the work", async ({ page }) => {
  await addVisit(page, "Q101", "2019");
  await page.goto("#/exhibitions/Q100");
  await page.locator("section").filter({ has: page.getByRole("heading", { name: "Erfasste Künstlerinnen und Künstler" }) })
    .getByRole("link", { name: "Zoé Prüfer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Zoé Prüfer" })).toBeVisible();
  await expect(page.getByText("geboren 1950", { exact: true })).toBeVisible();
  const section = (name: string) => page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name }) });
  await expect(section("In deinen Besuchen").getByRole("heading", { name: "Blaues Quadrat" })).toBeVisible();
  const works = section("Werke");
  await expect(works.getByText("3 von 7 erfassten Werken")).toBeVisible();
  await expect(works.locator(".gallery").getByRole("listitem")).toHaveCount(1);
  // Works without a picture are listed by name, also those whose file states no licence.
  await expect(works.getByRole("heading", { name: "Ohne freies Bild" })).toBeVisible();
  await expect(works.locator(".items").getByRole("listitem")).toHaveText([/Roter Kreis/, /Blaues Quadrat/]);
  const picture = works.getByRole("img", { name: "Grüne Linie" });
  await picture.scrollIntoViewIfNeeded();
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  await expect(works.locator(".credit")).toHaveText("Bild: Foto Person, CC BY 4.0, Wikimedia Commons");
  await expect(works.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute("href", "https://creativecommons.org/licenses/by/4.0");
  await expect(section("Erfasste Ausstellungen").getByRole("listitem")).toHaveCount(2);
});

test("work list shows credited pictures, and works without them", async ({ page, wikidata }) => {
  wikidata.picturesDown = true;
  await page.goto("#/exhibitions/Q100");
  const works = page.locator(".works > li");
  await expect(works).toHaveCount(2);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(works.getByRole("img")).toHaveCount(0);
  wikidata.picturesDown = false;
  await page.getByRole("button", { name: "Neu laden" }).click();
  const work = works.filter({ hasText: "Blaues Quadrat" });
  await expect(work.getByRole("img", { name: "Blaues Quadrat" })).toBeAttached();
  await expect(work.locator(".credit")).toHaveText("Bild: Foto Person, CC BY 4.0, Wikimedia Commons");
  // The other file states no licence.
  await expect(works.getByRole("img")).toHaveCount(1);
  // Without a picture, the work fills a place of the same size.
  const frame = (await work.getByRole("img").boundingBox())!;
  const label = (await works.filter({ hasText: "Roter Kreis" }).boundingBox())!;
  expect(label.width).toBeCloseTo(frame.width, 0);
  expect(label.height).toBeCloseTo(frame.height, 0);
});

test("artist page works without pictures and recovers them", async ({ page, wikidata }) => {
  wikidata.picturesDown = true;
  await page.goto("#/artists/Q400");
  await expect(page.getByText("Die Bilder konnten nicht geladen werden.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Grüne Linie" })).toBeVisible();
  wikidata.picturesDown = false;
  await page.getByRole("button", { name: "Noch mal versuchen" }).click();
  await expect(page.getByRole("img", { name: "Grüne Linie" })).toBeAttached();
  await expect(page.getByText("Die Bilder konnten nicht geladen werden.")).toHaveCount(0);
});

test("a work has its own page, with or without a picture", async ({ page, wikidata }) => {
  await addVisit(page, "Q101", "2019");
  await page.goto("#/exhibitions/Q100");
  const works = page.locator(".works > li");
  // A tap anywhere on the entry works, but the credit keeps its own links.
  await works.filter({ hasText: "Blaues Quadrat" }).click({ position: { x: 60, y: 60 } });
  await expect(page.getByRole("heading", { level: 1, name: "Blaues Quadrat" })).toBeFocused();
  await expect(page.getByRole("img", { name: "Blaues Quadrat" })).toBeAttached();
  await expect(page.locator(".credit")).toHaveText("Bild: Foto Person, CC BY 4.0, Wikimedia Commons");
  await expect(page.getByText("50 × 40,5 cm")).toBeVisible();
  const section = (name: string) => page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name }) });
  await expect(section("In deinen Besuchen").getByRole("link", { name: /2019, Zweites Haus/ })).toBeVisible();
  // The visited exhibition is not listed twice.
  await expect(section("Weitere Ausstellungen").getByRole("listitem")).toHaveCount(1);

  await page.goBack();
  // Known from the exhibition, so there is something to read even without a connection.
  wikidata.down = true;
  await works.getByRole("link", { name: "Roter Kreis" }).click();
  await expect(page.getByRole("alert")).toContainText("Gespeicherte Daten bleiben erhalten.");
  await expect(page.getByRole("heading", { level: 1, name: "Roter Kreis" })).toBeVisible();
  wikidata.down = false;
  await page.getByRole("button", { name: "Noch mal versuchen" }).click();
  await expect(page.getByText("noch kein freies Bild")).toBeVisible();
  await expect(section("In deinen Besuchen")).toHaveCount(0);
  await page.getByRole("link", { name: "Zoé Prüfer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Zoé Prüfer" })).toBeVisible();
});

test("artist with many exhibitions shows a few and leads to all of them", async ({ page, wikidata }) => {
  wikidata.many = true;
  // Holds no work or name, so the question whether the artist was seen gets "no" for an answer.
  await addVisit(page, "Q102", "2018");
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("#/artists/Q400");
    await expect(page.getByText("In deinen Besuchen nicht erfasst.")).toBeVisible();
    const exhibitions = page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name: "Erfasste Ausstellungen" }) });
    await expect(exhibitions.getByRole("listitem")).toHaveCount(5);
    await page.getByRole("navigation", { name: "Auf dieser Seite" }).getByRole("button", { name: "Ausstellungen 42" }).click();
    await expect(exhibitions.getByRole("heading", { level: 2 })).toBeFocused();
    await expect(exhibitions.getByRole("heading", { level: 2 })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    await exhibitions.getByRole("link", { name: /^Alle 42 anzeigen/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Erfasste Ausstellungen" })).toBeFocused();
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Läuft gerade 41", "Vergangen 1"]);
    await page.getByLabel("In 42 Ausstellungen filtern").fill("licht");
    await expect(page.locator(".rows").getByRole("listitem")).toHaveCount(1);
    await page.getByRole("button", { name: "Zurück", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Zoé Prüfer" })).toBeVisible();
  }
});

test("artist without works still lists exhibitions", async ({ page }) => {
  await page.goto("#/artists/Q401");
  await expect(page.getByText("noch keine Werke erfasst")).toBeVisible();
  await expect(page.getByRole("link", { name: /Farbe im Test/ })).toBeVisible();
});

test("nearby search sends only a rounded position", async ({ page, context, wikidata }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 49.00123, longitude: 8.38354 });
  await page.goto("#/");
  await expect(page.getByText("nur auf etwa 10 km gerundet").filter({ visible: true })).toBeVisible();
  expect(wikidata.queries).toEqual([]);
  await page.getByRole("link", { name: "In meiner Nähe" }).click();
  const running = page.locator("section").filter({ has: page.getByRole("heading", { name: "Läuft gerade 1" }) });
  await expect(running.getByRole("listitem")).toHaveCount(1);
  await expect(running.getByRole("link", { name: /Farbe im Test/ })).toContainText("1,5 km");
  await page.getByRole("link", { name: /^Testmuseum/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Testmuseum" })).toBeVisible();
  // Results survive a look at a museum.
  await page.getByRole("button", { name: "Zurück", exact: true }).click();
  await expect(running).toBeVisible();
  expect(wikidata.queries.filter((query) => query.includes("geof:distance"))).toHaveLength(2);
  expect(wikidata.queries.join()).toContain("Point(8.4 49)");
  expect(wikidata.queries.join()).not.toMatch(/8\.38|49\.00/);
});

for (const [code, language, title] of [
  ["en", "English", "More"], ["fr", "Français", "Plus"], ["it", "Italiano", "Altro"], ["es", "Español", "Más"],
  ["pl", "Polski", "Więcej"], ["lt", "Lietuvių", "Daugiau"], ["uk", "Українська", "Більше"], ["ru", "Русский", "Ещё"],
  ["tr", "Türkçe", "Diğer"], ["ar", "العربية", "المزيد"],
] as const) {
  test(`interface in ${language}, without sideways scrolling`, async ({ page }) => {
    await page.goto("#/more");
    await page.getByRole("button", { name: "Sprache: Deutsch" }).click();
    await page.getByRole("dialog").getByRole("button", { name: language, exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.locator("html")).toHaveAttribute("lang", code);
    await expect(page.locator("html")).toHaveAttribute("dir", code === "ar" ? "rtl" : "ltr");
    await page.setViewportSize({ width: 320, height: 640 });
    for (const path of ["#/", "#/nearby", "#/discover", "#/discover/all", "#/discover/nearby", "#/exhibitions", "#/exhibitions/Q100", "#/cities/Q900", "#/museums/Q200", "#/artists/Q400", "#/artists/Q400/exhibitions", "#/history", "#/collect", "#/collect/museums/Q200", "#/more"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
    }
  });
}

test("check in where you are, then look up what you have seen before", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 49.00123, longitude: 8.38354 });
  await addVisit(page, "Q101", "2019");
  await tab(page, "Start");
  await expect(page.getByRole("heading", { level: 1, name: "In welcher Ausstellung bist du?" })).toBeVisible();
  await page.getByRole("link", { name: "In meiner Nähe" }).click();
  await page.getByRole("link", { name: /Farbe im Test/ }).click();
  await page.getByRole("button", { name: "Ich bin gerade hier" }).click();

  await expect(page.getByText("Heute eingecheckt")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Farbe im Test" })).toBeFocused();
  const known = page.locator("section").filter({ has: page.getByRole("heading", { name: "Kennst du vermutlich schon" }) });
  await expect(known.getByRole("heading", { name: "Blaues Quadrat" })).toBeVisible();

  await page.getByLabel("Name oder Titel vom Schild").fill("prüfer");
  // Earlier visits answer the question, today's only confirms it.
  await expect(page.locator(".groups").first().locator(":scope > li").first()).toContainText("2019, Zweites Haus");
  await expect(page.locator(".groups").first().locator(":scope > li").last()).toContainText("Heute, Testmuseum");
  await expect(page.getByLabel("Name oder Titel vom Schild")).toBeFocused();

  await page.goto("#/exhibitions/Q100");
  await expect(page.getByRole("button", { name: "Ich bin gerade hier" })).toHaveCount(0);
  await page.getByRole("link", { name: "Name oder Werk nachschlagen" }).click();
  await page.getByLabel("Name oder Titel vom Schild").fill("");
  await page.getByRole("button", { name: /Bearbeiten/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Löschen" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "In welcher Ausstellung bist du?" })).toBeVisible();
});

test("discover matches running exhibitions on the device only", async ({ page, context, wikidata }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 49.00123, longitude: 8.38354 });
  await page.goto("#/");
  await tab(page, "Entdecken");
  const section = (name: string) => page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name }) });
  await expect(section("Für dich").getByRole("link", { name: "Besuch nachtragen" })).toBeVisible();
  await expect(section("Besonders gut erfasst").getByRole("listitem")).toHaveCount(2);

  await addVisit(page, "Q101", "2019");
  const before = wikidata.queries.length;
  await tab(page, "Entdecken");
  const matches = section("Für dich").getByRole("listitem");
  // A known museum alone is no reason.
  await expect(matches).toHaveCount(1);
  const match = matches.first();
  await expect(match).toContainText("Neues von Zoé");
  await expect(match).toContainText("Testmuseum, Testland");
  await expect(match).toContainText("Zoé Prüfer kennst du aus „Licht en Test“");

  await page.getByRole("button", { name: "Standort verwenden" }).click();
  await expect(match).toContainText("1,5 km");
  // Recommended above, so it is only part of the complete list here.
  await expect(section("In deiner Nähe").getByRole("listitem")).toHaveCount(0);
  await section("In deiner Nähe").getByRole("link", { name: "Alle 1 anzeigen: In deiner Nähe" }).click();
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);
  await page.goBack();
  // Neither the visits nor the location were sent anywhere.
  expect(wikidata.queries).toHaveLength(before);
  expect(wikidata.queries.join()).not.toMatch(/8\.38|49\.00|geof:distance/);

  wikidata.down = true;
  await page.getByRole("button", { name: "Neu laden" }).click();
  await expect(page.getByRole("alert")).toContainText("Gespeicherte Daten bleiben erhalten.");
  await match.getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: "Neues von Zoé" })).toBeVisible();
  // The menu still shows where the exhibition was opened from.
  await expect(page.getByRole("navigation").getByRole("link", { name: "Entdecken" })).toHaveAttribute("aria-current", "true");
});

test("a recommendation can be pushed back to make room for the next one", async ({ page, context, wikidata }) => {
  wikidata.many = true;
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 49.00123, longitude: 8.38354 });
  await addVisit(page, "Q101", "2019");
  await page.goto("#/discover");
  const main = page.getByRole("main");
  const section = (name: string) => page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name }) });
  const rows = section("Für dich").getByRole("listitem");
  const titles = () => rows.locator(".row-title").allTextContents();
  await expect(rows).toHaveCount(5);
  const before = await titles();

  await rows.nth(1).getByRole("button", { name: `Nach hinten: ${before[1]}` }).click();
  await expect(main.getByText(`Nach hinten geschoben: ${before[1]}`)).toBeVisible();
  await expect(rows).toHaveCount(5);
  expect((await titles()).slice(0, 4)).toEqual([before[0], ...before.slice(2)]);
  await expect(rows.nth(1).getByRole("button")).toBeFocused();
  await main.getByRole("button", { name: "Rückgängig" }).click();
  await expect(rows.nth(1)).toContainText(before[1]!);
  expect(await titles()).toEqual(before);

  await rows.nth(1).getByRole("button").click();
  await expect(rows.nth(1)).not.toContainText(before[1]!);
  await page.reload();
  await expect(rows).toHaveCount(5);
  expect(await titles()).not.toContain(before[1]);
  await section("Für dich").getByRole("link", { name: /^Alle 10 anzeigen/ }).click();
  await expect(main.getByRole("listitem")).toHaveCount(10);
  await expect(main.getByRole("listitem").last()).toContainText(before[1]!);
  await page.goBack();

  // Something new nearby makes room too, and does not come back right below.
  await main.getByRole("button", { name: "Standort verwenden" }).click();
  const fresh = rows.filter({ hasText: "Mal was Neues" });
  const title = (await fresh.locator(".row-title").textContent())!;
  await fresh.getByRole("button").click();
  await expect(fresh.getByText(title, { exact: true })).toHaveCount(0);
  await expect(section("In deiner Nähe").getByText(title, { exact: true })).toHaveCount(0);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    // Message and button share one line.
    expect((await main.locator(".action-bar").boundingBox())!.height).toBeLessThan(90);
  }
});

test("discover says that it is still looking while details of the visits are missing", async ({ page, wikidata }) => {
  await page.goto("#/discover");
  await expect(page.getByRole("heading", { name: "Besonders gut erfasst" })).toBeVisible();
  await addVisit(page, "Q101", "2019");
  // As after an update of the app.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open("exhibition-visits");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const change = open.result.transaction("exhibitions", "readwrite");
      const store = change.objectStore("exhibitions");
      const get = store.get("Q101");
      get.onsuccess = () => store.put({ ...get.result, extra: null, creatorIds: [], workIds: [] });
      change.oncomplete = () => { open.result.close(); resolve(); };
    };
  }));
  let release = () => {};
  wikidata.hold = new Promise((resolve) => { release = resolve; });
  await page.goto("#/discover");
  await page.reload();
  const main = page.getByRole("main");
  await expect(main.getByText("Passende Ausstellungen werden gesucht …")).toBeVisible();
  await expect(main.getByText("Gerade läuft nichts")).toHaveCount(0);
  release();
  await expect(main.getByText("Zoé Prüfer kennst du aus")).toBeVisible();
  await expect(main.getByText("Passende Ausstellungen werden gesucht …")).toHaveCount(0);
});

test("discover remembers the location only after asking, and forgets it again", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 49.00123, longitude: 8.38354 });
  const stored = () => page.evaluate(() => localStorage.getItem("settings") ?? "");
  const use = page.getByRole("button", { name: "Standort verwenden" });
  const question = page.getByRole("group", { name: "Standort fürs nächste Mal merken?" });
  await page.goto("#/discover");
  await use.click();
  await expect(question).toBeVisible();
  expect(await stored()).not.toMatch(/49|8\.38/);

  await question.getByRole("button", { name: "Merken" }).click();
  await expect(page.getByText("Dein Standort ist auf diesem Gerät gemerkt.")).toBeFocused();
  expect(JSON.parse(await stored()).location).toEqual({ lat: 49, lon: 8.38 });
  await page.reload();
  // Rounded, so the distance is too.
  await expect(page.locator(".distance").first()).toHaveText("2 km");
  await expect(use).toHaveCount(0);

  await tab(page, "Mehr");
  await page.getByRole("button", { name: "Standort löschen" }).click();
  await expect(page.getByText("Standort gelöscht.")).toBeVisible();
  expect(JSON.parse(await stored()).location).toBeNull();
  await tab(page, "Entdecken");
  await use.click();
  await question.getByRole("button", { name: "Jedes Mal neu" }).click();
  await page.reload();
  await use.click();
  await expect(page.locator(".distance").first()).toBeVisible();
  await expect(question).toHaveCount(0);
});

test("discover leads to complete lists that can be filtered and grouped", async ({ page, wikidata }) => {
  wikidata.many = true;
  await page.goto("#/discover");
  const main = page.getByRole("main");
  const rows = main.getByRole("listitem");
  await expect(rows).toHaveCount(5);
  await main.getByRole("link", { name: "Alle 42 anzeigen: Laufende Ausstellungen" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Laufende Ausstellungen" })).toBeFocused();
  await expect(rows).toHaveCount(42);
  await expect(page.getByRole("navigation").getByRole("link", { name: "Entdecken" })).toHaveAttribute("aria-current", "true");

  await main.getByText("Nach Land").click();
  const country = page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name: "Testland" }) });
  await expect(country.getByRole("listitem")).toHaveCount(21);
  await page.getByLabel("In 42 Ausstellungen filtern").fill("testland probe 3");
  await expect(rows).toHaveCount(8);

  // "Back" finds the list as it was left.
  await rows.last().getByRole("link").scrollIntoViewIfNeeded();
  await rows.last().getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: /Probe/ })).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("In 42 Ausstellungen filtern")).toHaveValue("testland probe 3");
  await expect(rows).toHaveCount(8);
  await page.getByLabel("In 42 Ausstellungen filtern").fill("nichts davon");
  await expect(main.getByText("Hier ist nichts Passendes dabei.")).toBeVisible();
  await main.getByRole("button", { name: "Zurück", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Entdecken" })).toBeVisible();
});

test("back returns to the same place on a page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto("#/exhibitions/Q100");
  const work = page.getByRole("link", { name: "Roter Kreis" });
  await expect(work).toBeVisible();
  await page.evaluate(() => scrollTo(0, 500));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(500);
  await page.waitForTimeout(100);
  await work.evaluate((link: HTMLElement) => link.click());
  await expect(page.getByRole("heading", { level: 1, name: "Roter Kreis" })).toBeVisible();
  await page.goBack();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(500);
});

test("checking in to an exhibition at several places only asks where", async ({ page }) => {
  await page.goto("#/exhibitions/Q106");
  await page.getByRole("button", { name: "Ich bin gerade hier" }).click();
  const dialog = page.getByRole("dialog", { name: "Wo bist du gerade?" });
  await expect(dialog.getByRole("radio")).toHaveCount(2);
  await dialog.getByText("Zweites Haus").click();
  await dialog.getByRole("button", { name: "Ich bin gerade hier" }).click();
  await expect(page.getByText("Heute eingecheckt")).toBeVisible();
  await expect(page.getByText("Zweites Haus")).toBeVisible();
});

test("a check-in lasts for the day only", async ({ page }) => {
  await page.goto("#/exhibitions/Q100");
  await page.getByRole("button", { name: "Ich bin gerade hier" }).click();
  await expect(page.getByText("Heute eingecheckt")).toBeVisible();
  await page.clock.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "In welcher Ausstellung bist du?" })).toBeVisible();
  await tab(page, "Besuche");
  await expect(page.getByRole("link", { name: /Farbe im Test/ })).toBeVisible();
});

test("without a location, the search is offered instead", async ({ page, context }) => {
  await context.clearPermissions();
  await page.goto("#/");
  await tab(page, "Entdecken");
  await page.getByRole("button", { name: "Standort verwenden" }).click();
  await expect(page.getByRole("main").getByRole("link", { name: "Ausstellung suchen" })).toBeVisible();
  await tab(page, "Start");
  await page.getByRole("link", { name: "In meiner Nähe" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("link", { name: "Ausstellung suchen" }).click();
  await expect(page.getByLabel("Titel, Name, Museum oder Stadt")).toBeFocused();
});

test("usable with the keyboard", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "WebKit only tabs to links if the system setting is on");
  await page.goto("#/exhibitions/Q100");
  await expect(page.getByText("Zuletzt aktualisiert")).toBeVisible();
  const button = page.getByRole("button", { name: "Da war ich", exact: true });
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("the language can be changed on the start page, by keyboard too", async ({ page }) => {
  await page.goto("#/");
  await page.getByRole("button", { name: "Sprache: Deutsch" }).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Sprache" });
  await expect(dialog.getByRole("listitem")).toHaveCount(12);
  // Nothing has been chosen yet, so the app follows the device.
  const current = dialog.getByRole("button", { name: "Sprache des Geräts Deutsch" });
  await expect(current).toHaveAttribute("aria-current", "true");
  await expect(current).toBeFocused();
  await dialog.getByRole("button", { name: "Lietuvių" }).focus();
  await page.keyboard.press("Enter");
  // The focus returns to the button, which now speaks the new language.
  await expect(page.getByRole("button", { name: "Kalba: Lietuvių" })).toBeFocused();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kurioje parodoje esi?");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "lt");

  await page.getByRole("button", { name: "Kalba: Lietuvių" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Lietuvių" })).toHaveAttribute("aria-current", "true");
  await page.getByRole("dialog").getByRole("button", { name: "Įrenginio kalba Deutsch" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  // A change on the device is followed at once.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "languages", { value: ["pl-PL"], configurable: true });
    dispatchEvent(new Event("languagechange"));
  });
  await expect(page.locator("html")).toHaveAttribute("lang", "pl");
});

test("the area behind the status bar has the colour of the page's head, in light and dark", async ({ page }) => {
  const background = (selector: string) =>
    page.locator(selector).filter({ visible: true }).first().evaluate((element) => getComputedStyle(element).backgroundColor);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const path of ["#/", "#/exhibitions/Q100", "#/cities/Q900"]) {
      await page.goto(path);
      await expect.poll(async () => await background("body") === await background(".head")).toBe(true);
    }
    expect(await background("main")).toBe(colorScheme === "light" ? "rgb(255, 255, 255)" : "rgb(19, 19, 19)");
  }
  // Without a new page in between
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => background("body")).toBe(await background(".head"));
});

test("the window is named after the page", async ({ page }) => {
  await page.goto("#/");
  await expect(page).toHaveTitle("Start · Déjà Art");
  await page.goto("#/exhibitions/Q100");
  await expect(page).toHaveTitle("Farbe im Test · Déjà Art");
  await page.goto("#/exhibitions");
  await expect(page).toHaveTitle("Ausstellung finden · Déjà Art");
  await tab(page, "Entdecken");
  await expect(page).toHaveTitle("Entdecken · Déjà Art");
  await tab(page, "Start");
  await expect(page).toHaveTitle("Start · Déjà Art");
});

test("a search on the start page can go on as a search for exhibitions", async ({ page }) => {
  await addVisit(page, "Q101", "2019");
  const requests: string[] = [];
  page.on("request", (request) => requests.push(decodeURIComponent(request.url() + (request.postData() ?? ""))));
  await searchFor(page, "Farbe");
  await expect(page.getByText("In deinen Besuchen nicht gefunden.").last()).toBeVisible();
  const onwards = page.getByRole("link", { name: "Besuch nachtragen Ausstellung finden: „Farbe“" });
  await expect(onwards).toBeVisible();
  // Until the link is followed, the text stays on the device.
  expect(requests.filter((request) => request.includes("Farbe"))).toEqual([]);

  await onwards.click();
  await expect(page.getByLabel("Titel, Name, Museum oder Stadt")).toHaveValue("Farbe");
  await expect(page.getByRole("link", { name: /Farbe im Test/ })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Ausstellung finden" })).toBeFocused();

  await page.goBack();
  await expect(page.getByLabel("Name oder Titel vom Schild")).toHaveValue("Farbe");
  // Also offered next to matches, and a second search replaces the first.
  await page.getByLabel("Name oder Titel vom Schild").fill("Quadrat");
  await expect(page.getByRole("heading", { name: "Blaues Quadrat" })).toBeVisible();
  await page.getByRole("link", { name: /„Quadrat“/ }).click();
  await expect(page.getByLabel("Titel, Name, Museum oder Stadt")).toHaveValue("Quadrat");
});

test("opening a list further moves the focus to the first new entry", async ({ page, wikidata }) => {
  wikidata.many = true;
  await page.route("https://query-next.wikidata.org/**", async (route) => {
    const query = new URLSearchParams(route.request().postData() ?? new URL(route.request().url()).search).get("query")!;
    if (!query.includes("geof:distance") || query.includes("?until")) return route.fallback();
    const uri = (id: string) => ({ type: "uri", value: `http://www.wikidata.org/entity/${id}` });
    const bindings = Array.from({ length: 30 }, (_, i) => ({
      venue: uri(`Q${1000 + i}`), location: { type: "literal", value: "Point(8.4 49.01)" }, count: { type: "literal", value: "1" },
    }));
    await route.fulfill({ json: { head: { vars: [] }, results: { bindings } }, headers: { "access-control-allow-origin": "*" } });
  });
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 49.00123, longitude: 8.38354 });
  await page.goto("#/nearby");
  await page.getByRole("button", { name: "Standort verwenden" }).click();
  const rows = page.locator("section").filter({ has: page.getByRole("heading", { name: /Umkreis/ }) }).getByRole("listitem");
  await expect(rows).toHaveCount(15);
  await page.getByRole("button", { name: "15 weitere anzeigen" }).click();
  await expect(rows).toHaveCount(30);
  await expect(rows.nth(15).getByRole("link")).toBeFocused();
});

test("the tagline shows only until the first visit", async ({ page }) => {
  await page.goto("#/");
  const tagline = page.getByText("Wo war das noch mal?");
  await expect(tagline).toBeVisible();
  await addVisit(page, "Q101", "2019");
  await page.goto("#/");
  await expect(page.getByRole("heading", { level: 1, name: "In welcher Ausstellung bist du?" })).toBeVisible();
  await expect(tagline).toHaveCount(0);
});

test("an exhibition names those with the most works first", async ({ page }) => {
  await page.goto("#/exhibitions/Q100");
  // By name alone, Ida would come first.
  await expect(page.locator(".tags").getByRole("listitem")).toHaveText([/^Zoé Prüfer/, /^Ida Ohnewerk/]);
});

test("an exhibition shows the number of works next to a name", async ({ page }) => {
  await page.goto("#/exhibitions/Q100");
  const names = page.locator(".tags");
  await expect(names.getByRole("link", { name: /^Zoé Prüfer \(\d+ Werke? erfasst\)$/ })).toBeVisible();
  await expect(names.locator(".count").first()).toHaveText(/^\d+$/);
  // Nothing is recorded for Ida, so there is no number.
  await expect(names.getByRole("link", { name: "Ida Ohnewerk", exact: true })).toBeVisible();
});

test("several earlier visits are added in a row and can be searched right away", async ({ page, wikidata }) => {
  await page.goto("#/");
  await page.getByRole("link", { name: "Besuch nachtragen" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Wo warst du schon?" })).toBeFocused();
  const visible = page.getByRole("main").locator(":scope > :not([hidden])");
  await visible.getByLabel("Titel, Name, Museum oder Stadt").fill("Testmuseum");
  await visible.getByRole("button", { name: "Suchen", exact: true }).click();
  await visible.getByRole("link", { name: /^Testmuseum/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Testmuseum" })).toBeVisible();

  const row = (name: string) => visible.getByRole("button", { name, exact: false }).and(page.locator("[aria-pressed]"));
  // Nobody can have been to what has not opened yet.
  await expect(row("Kommt noch")).toHaveCount(0);
  await expect(visible.getByRole("link", { name: "Fertig" })).toHaveCount(0);
  const before = wikidata.queries.length;
  await row("Farbe im Test").click();
  await row("Leere Ausstellung").click();
  await row("Wanderschau").click();
  await expect(visible.locator("[aria-pressed=true]")).toHaveCount(3);
  // A stray tap can be taken back.
  await row("Wanderschau").click();
  await expect(row("Wanderschau")).toHaveAttribute("aria-pressed", "false");
  await expect(visible.getByText("2 Ausstellungen, 2 Namen zum Nachschlagen")).toBeVisible();
  // The details of all visits came together.
  expect(wikidata.queries.slice(before).filter((query) => query.includes("owl:sameAs"))).toHaveLength(1);

  await visible.getByRole("button", { name: "Bearbeiten: Leere Ausstellung" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Jahr" })).toHaveValue("2018");
  await page.getByRole("dialog").getByRole("textbox", { name: "Jahr" }).fill("2017");
  await page.getByRole("button", { name: "Speichern" }).click();
  // Now it has a date of its own, which a tap must not delete.
  await expect(row("Leere Ausstellung")).toHaveCount(0);

  await visible.getByRole("link", { name: "Fertig" }).click();
  // A running exhibition was not checked in to by this.
  await expect(page.getByRole("heading", { level: 1, name: "In welcher Ausstellung bist du?" })).toBeVisible();
  await page.getByLabel("Name oder Titel vom Schild").fill("Blaues Quadrat");
  await expect(page.getByRole("heading", { name: "Blaues Quadrat" })).toBeVisible();

  // Later, older visits are safe, and the way back leads to the list.
  await tab(page, "Besuche");
  await page.reload();
  await page.getByRole("link", { name: "Besuch nachtragen" }).click();
  await page.goto("#/collect/museums/Q200");
  await expect(row("Wanderschau")).toBeVisible();
  await expect(row("Farbe im Test")).toHaveCount(0);
  await visible.getByRole("link", { name: "Fertig" }).click();
  await expect(page.locator(".history > li")).toHaveCount(2);
});

test("adding visits starts with museums nearby, and results survive a look at one", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 49.00123, longitude: 8.38354 });
  await page.goto("#/collect");
  const visible = page.getByRole("main").locator(":scope > :not([hidden])");
  await visible.getByRole("button", { name: "In meiner Nähe" }).click();
  await visible.getByRole("link", { name: /^Testmuseum/ }).click();
  await expect(visible.locator("[aria-pressed]").first()).toBeVisible();
  await page.getByRole("button", { name: "Zurück", exact: true }).click();
  await expect(visible.getByRole("link", { name: /^Testmuseum/ })).toBeVisible();
});

test("a visit can only be added once the exhibition has opened", async ({ page }) => {
  await page.goto("#/exhibitions/Q107");
  await expect(page.getByText("Zuletzt aktualisiert")).toBeVisible();
  await expect(page.getByText("Demnächst")).toBeVisible();
  await expect(page.locator(".action-bar")).toHaveCount(0);
  // Over: no check-in.
  await page.goto("#/exhibitions/Q101");
  await expect(page.getByRole("button", { name: "Da war ich", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ich bin gerade hier" })).toHaveCount(0);
  // Running: both.
  await page.goto("#/exhibitions/Q100");
  await expect(page.getByRole("button", { name: "Da war ich", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ich bin gerade hier" })).toBeVisible();
});

test("the date of a visit is never invented, and the dialog keeps its size", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("#/exhibitions/Q108");
  await page.getByRole("button", { name: "Da war ich", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: "Weiß ich nicht mehr" })).toBeChecked();
  const sheet = page.locator(".sheet");
  const height = (await sheet.boundingBox())!.height;
  for (const precision of ["Tag", "Jahr", "Monat"]) {
    await dialog.locator(".segments").getByText(precision, { exact: true }).click();
    expect((await sheet.boundingBox())!.height, precision).toBeCloseTo(height, 0);
    expect(await sheet.evaluate((element) => element.scrollWidth - element.clientWidth), precision).toBe(0);
    await page.getByRole("button", { name: "Speichern" }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await dialog.locator(".segments").getByText("Weiß ich nicht mehr").click();
  }
  await dialog.locator(".segments").getByText("Monat", { exact: true }).click();
  // The month tells the year.
  await dialog.getByLabel("Monat", { exact: true }).last().selectOption("02");
  await expect(dialog.getByRole("textbox", { name: "Jahr" })).toHaveValue("2019");
  await dialog.getByLabel("Monat", { exact: true }).last().selectOption("10");
  await expect(dialog.getByRole("textbox", { name: "Jahr" })).toHaveValue("2018");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.locator(".own-visits")).toContainText("Oktober 2018");
});

test("a forgotten date lets the museum lead", async ({ page }) => {
  await page.goto("#/exhibitions/Q101");
  await page.getByRole("button", { name: "Da war ich", exact: true }).click();
  await page.getByText("Weiß ich nicht mehr").first().click();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(savedVisit(page)).toBeVisible();
  await searchFor(page, "Blaues Quadrat");
  const visit = page.getByRole("link", { name: /Licht en Test/ });
  await expect(visit.locator(".row-title")).toHaveText("Zweites Haus");
  await expect(visit.locator(".muted")).toHaveText("Laufzeit: Jan.–Juni 2019");
});

test("the way to the export ends at the export, not above the visits", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 480 });
  for (const [id, year] of [["Q100", "2021"], ["Q101", "2019"], ["Q102", "2018"]] as const) await addVisit(page, id, year);
  await tab(page, "Mehr");
  await page.getByRole("link", { name: "Zum Export" }).click();
  await expect(page.getByRole("heading", { name: "Sichern und übertragen" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "Exportieren" })).toBeInViewport();
});

test("the exact day of a past visit needs only day and month", async ({ page }) => {
  await page.goto("#/exhibitions/Q108");
  await page.getByRole("button", { name: "Da war ich", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator(".segments").getByText("Tag", { exact: true }).click();
  const day = dialog.getByRole("textbox", { name: "Tag" });
  await expect(day).toHaveValue("");
  await day.fill("31");
  await dialog.getByRole("combobox", { name: "Monat" }).selectOption("02");
  await expect(dialog.getByRole("textbox", { name: "Jahr" })).toHaveValue("2019");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(day).toBeFocused();
  await day.fill("3");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.locator(".own-visits")).toContainText("3. Februar 2019");
  // Opens again as it was saved.
  await page.getByRole("button", { name: /Bearbeiten/ }).click();
  await expect(day).toHaveValue("03");
  await expect(dialog.getByRole("combobox", { name: "Monat" })).toHaveValue("02");
});
