import { expect, test, type Page } from "@playwright/test";
import { syncCalendarList } from "../../src/domains/calendar/calendars";
import { createLocalEvent } from "../../src/domains/calendar/events";
import { recordEncounter } from "../../src/domains/crm/encounters";
import { addLink, addPersonRole } from "../../src/domains/crm/identities";
import { createPerson } from "../../src/domains/crm/people";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, withTransaction, type Pool } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { linkItems } from "../../src/lib/items/links";
import { addDays, localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Recette de la Communication V7 (étape 10D) : le parcours de référence de bout en bout, puis les contrôles croisés
 * qu'aucune étape ne portait : mêmes écrans à cinq largeurs, zoom 200 %, thème sombre, noms très longs, objet absent,
 * HTML large, lecture qui ne bouge pas quand la fiche s'ouvre, refus sans session. Données fictives ; rien ne part.
 */
const TAG = "recette-10d";
const GROUP = "Groupe recette (e2e-10d)";
const SUBJECT = "Programme de la rencontre (e2e-10d)";
const LONG_NAME = "Maximilienne-Alexandrine de la Fontaine-Montmorency-Saint-Germain (e2e-10d)";
const LONG_WORD = `https://example.test/${"tres-long-".repeat(30)}fin`;
let page: Page;
let pool: Pool;
let tokenId = "";
let eventId = "";
let encounterId = "";
const people: Record<"ada" | "bo" | "long", string> = { ada: "", bo: "", long: "" };
const mails: Record<string, string> = {};
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-recette-${name}.png` });
};
/** Une colonne de lecture affichée mais trop étroite, ou coupée par son cadre : la page, elle, ne déborde pas. */
const squeezed = () =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[aria-label="Lecture"], [aria-label="Détail du message"], [aria-label="Conversations"]')]
      .filter((el) => el.offsetParent !== null)
      .filter((el) => el.clientWidth < 280 || el.scrollWidth > el.clientWidth || el.getBoundingClientRect().right > window.innerWidth)
      .map((el) => `${el.ariaLabel} : ${el.clientWidth} px affichés pour ${el.scrollWidth}`),
  );
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function mail(key: string, from: [string, string], subject: string, body: { text?: string; html?: string }) {
  const item = await createItem(
    pool,
    { kind: "mail", title: subject || "(sans objet)", source: "e2e-10d", externalId: key },
    "connector:e2e-10d",
  );
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, to_addresses, subject, snippet,
                                body_text, body_html, attachments, received_at)
     VALUES ($1, 'e2e-10d', $2, $2, 'inbox', $3, $4, '[{"name":"Alex","address":"alex@example.test"}]', $5, 'Extrait fictif', $6, $7, '[]', now())`,
    [item.id, key, from[0], from[1], subject, body.text ?? "Texte fictif.", body.html ?? null],
  );
  await pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, needs_reply) VALUES ($1, 'done', 'action', 2, 'rules', true)`,
    [item.id],
  );
  mails[key] = item.id;
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  const person = async (givenName: string, familyName: string, email: string) =>
    (await createPerson(pool, { givenName, familyName, tags: [TAG], emails: [{ label: null, value: email }], inICloud: false }, "owner"))
      .id;
  people.ada = await person("Ada", "Recette e2e10d", "ada.10d@example.test");
  people.bo = await person("Bo", "Recette e2e10d", "bo.10d@example.test");
  people.long = await person("Maximilienne-Alexandrine", "de la Fontaine-Montmorency-Saint-Germain (e2e-10d)", "long.10d@example.test");
  await addPersonRole(pool, { personId: people.ada, typeId: "ami-proche", startedOn: "2016-03-01" }, "owner");
  await addPersonRole(pool, { personId: people.bo, typeId: "collegue", startedOn: "2020-01-01", endedOn: "2022-06-30" }, "owner");
  await addLink(pool, { from: { personId: people.ada }, to: { personId: people.bo }, typeId: "ami", startedOn: "2020-09-01" }, "owner");
  encounterId = (
    await recordEncounter(
      pool,
      {
        personIds: [people.ada],
        occurredAt: new Date(Date.now() - 20 * 86_400_000).toISOString(),
        place: "Café fictif",
        reason: "Parler du tournoi",
      },
      "owner",
    )
  ).id;
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('e2e-10d', 'gmail', 'Gmail e2e-10d', false, '{"address":"alex@example.test","provider":"google"}')
     ON CONFLICT (id) DO NOTHING`,
  );
  await mail("ada", ["Ada Recette", "ada.10d@example.test"], SUBJECT, { text: "Voici le programme fictif." });
  await mail("sans-objet", [LONG_NAME, "long.10d@example.test"], "", { text: `Un lien sans espace : ${LONG_WORD}` });
  await mail("large", ["Lettre large", "lettre.10d@example.test"], "Lettre en tableau large (e2e-10d)", {
    html: `<table width="1400"><tr>${"<td style='width:200px'>Colonne fictive</td>".repeat(7)}</tr></table><p>${"mot".repeat(200)}</p>`,
  });
  const today = localDate();
  await pool.query(`INSERT INTO connectors (id, kind, label, enabled) VALUES ('cal-e2e-10d', 'demo-calendar', 'Fictif 10d', false)`);
  await withTransaction(pool, (client) =>
    syncCalendarList(
      client,
      "cal-e2e-10d",
      [{ url: "https://calendrier.example.test/10d/", displayName: "Agenda 10d", color: null, ctag: null }],
      { writable: true, actor: "system" },
    ),
  );
  const calendarId = (await pool.query<{ id: string }>(`SELECT id FROM calendars WHERE connector_id = 'cal-e2e-10d'`)).rows[0]!.id;
  eventId = (
    await createLocalEvent(
      pool,
      { title: "Point recette (e2e-10d)", startDate: addDays(today, 2), startTime: "11:00", durationMinutes: 45, calendarId },
      "owner",
    )
  ).id;
  await linkItems(pool, { fromItemId: eventId, toItemId: people.ada, relation: "involves" }, "owner");

  const token = await createCaptureToken(pool, { label: "Relève (e2e-10d)", scope: "messages" }, "owner");
  tokenId = token.record.id;
  const item = (chat: string, id: string, sender: string, text: string, minutes: number) => ({
    chat,
    id,
    outgoing: false,
    sender,
    timestamp: new Date(Date.now() - minutes * 60_000).toISOString(),
    sortKey: String(30_000_000 - minutes),
    text,
  });
  const response = await page.request.post("/api/capture/messages", {
    headers: { Authorization: `Bearer ${token.token}` },
    data: {
      version: 2,
      platform: "WhatsApp",
      account: "compte-e2e-10d",
      chats: [
        { id: "e2e-10d-groupe", type: "group", title: GROUP },
        { id: "e2e-10d-long", type: "single", title: LONG_NAME },
      ],
      items: [
        item("e2e-10d-groupe", "g1", "Ada Recette", "On propose 10 h.", 40),
        item("e2e-10d-groupe", "g2", "Bo Recette", "Plutôt 11 h.", 30),
        item("e2e-10d-long", "l1", LONG_NAME, `Un lien sans espace : ${LONG_WORD}`, 20),
      ],
    },
  });
  expect(response.ok()).toBe(true);
});

test.afterAll(async () => {
  await pool
    ?.query(
      `DELETE FROM message_accounts WHERE id IN (SELECT t.account_id FROM message_threads t JOIN message_entries e ON e.thread_id = t.id
         WHERE e.sort_key = $1)`,
      [String(30_000_000 - 40).padStart(40, "0")],
    )
    .catch(() => {});
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  if (encounterId) await pool?.query("DELETE FROM crm_encounters WHERE id = $1", [encounterId]).catch(() => {});
  await pool
    ?.query("DELETE FROM items WHERE id = ANY($1::uuid[])", [[eventId, ...Object.values(people), ...Object.values(mails)].filter(Boolean)])
    .catch(() => {});
  await pool?.query("DELETE FROM connectors WHERE id IN ('e2e-10d', 'cal-e2e-10d')").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const groupThread = async () =>
  (
    await pool.query<{ id: string }>(`SELECT DISTINCT thread_id AS id FROM message_entries WHERE sort_key = $1`, [
      String(30_000_000 - 40).padStart(40, "0"),
    ])
  ).rows[0]!.id;

test("parcours de référence : annuaire filtré, fiche, rencontre, groupe, mail, connaissance commune, deux périodes, rappel", async () => {
  // Un résultat filtré, une carte, la fiche avec sa liste latérale.
  await page.goto(`/contacts?etiquette=${TAG}`);
  await page.getByRole("list", { name: "Personnes" }).getByRole("link", { name: "Ada Recette e2e10d", exact: true }).click();
  const isAda = () => expect(page.getByRole("heading", { name: "Ada Recette e2e10d", level: 1 })).toBeVisible();
  await isAda();
  await expect(page.getByRole("navigation", { name: "Résultats de l'annuaire" }).getByRole("link")).toHaveCount(3);
  const fiche = page.url();
  // Une rencontre.
  await expect(page.getByRole("region", { name: "Dernière rencontre confirmée" })).toContainText("Café fictif");
  await capture("1-fiche");
  // Un groupe, puis un fil de mails, et le retour au même contact, dans le même résultat filtré.
  await page.goto(`/messages?fil=${await groupThread()}`);
  await expect(page.getByRole("log", { name: `Messages de ${GROUP}` })).toContainText("Plutôt 11 h.");
  await capture("2-groupe");
  await page.goto(`/mails?compte=e2e-10d&fil=${mails.ada}`);
  await page
    .getByRole("button", { name: /^Ada Recette.* — ouvrir la fiche$/ })
    .first()
    .click();
  await page
    .getByRole("dialog", { name: /Ada Recette/ })
    .getByRole("link", { name: "Voir la fiche complète" })
    .click();
  await isAda();
  await page.goto(fiche);
  await isAda();
  await expect(page.getByRole("navigation", { name: "Résultats de l'annuaire" }).getByRole("link")).toHaveCount(3);
  // Une connaissance commune : Bo, par Ada.
  await page.goto(`/contacts/reseau/chemins?de=moi&vers=${people.bo}`);
  await expect(page.getByRole("region", { name: /Toi → Bo Recette/ })).toContainText("Ada Recette");
  await capture("3-chemin");
  // Deux périodes du réseau, puis le retour à la vue actuelle.
  await page.goto("/contacts/reseau");
  await page.getByRole("link", { name: "Évolution", exact: true }).click();
  await page.getByLabel("Personne", { exact: true }).fill("Recette e2e10d");
  const date = page.getByRole("heading", { level: 2 }).first();
  const names = page.getByRole("img", { name: /Ton réseau en/ }).locator("title");
  const seen: Record<string, string[]> = {};
  for (const [year, given] of [
    ["2016", "Ada"],
    ["2020", "Bo"],
  ] as const) {
    await page.getByText(new RegExp(`^${year} · `)).click();
    await page
      .locator("details")
      .filter({ has: page.locator("summary", { hasText: new RegExp(`^${year} · `) }) })
      .getByRole("button", { name: new RegExp(`Voir le réseau à cette date : .*${given}`) })
      .first()
      .click();
    await expect(date).toContainText(year);
    seen[year] = await names.allTextContents();
  }
  expect(seen["2016"]).toEqual(["Ada Recette e2e10d"]);
  expect(seen["2020"]).toEqual(expect.arrayContaining(["Ada Recette e2e10d", "Bo Recette e2e10d"]));
  await capture("4-evolution");
  await page.getByRole("link", { name: "Quitter" }).click();
  await expect(page.getByRole("heading", { name: "Mon réseau", level: 1 })).toBeVisible();
  // Un rappel personnalisé, depuis la fiche.
  await page.goto(`/contacts/${people.ada}?onglet=relation`);
  await page.getByText(/^Activer un rappel/).click();
  await page.getByRole("combobox", { name: "Rythme", exact: true }).selectOption("60");
  await page.getByRole("button", { name: "Activer", exact: true }).click();
  await expect
    .poll(async () => (await pool.query(`SELECT keep_in_touch_days AS d FROM crm_people WHERE item_id = $1`, [people.ada])).rows[0].d)
    .toBe(60);
  // La fiche rouverte dit ce rythme (elle plantait dès qu'un rappel était actif : trouvé par cette recette).
  await page.goto(`/contacts/${people.ada}?onglet=details`);
  await isAda();
  await expect(page.locator("#suivi")).toContainText("tous les 60 jours");
  await capture("5-rappel");
});

test("lire un mail puis ouvrir la fiche : la lecture garde sa place, sa taille et son défilement", async () => {
  await page.goto(`/mails?compte=e2e-10d&fil=${mails.ada}`);
  const reader = page.getByRole("region", { name: "Lecture" });
  // Un seul message : l'objet et les actions du fil restent à l'écran, rien n'a défilé.
  await expect(reader.getByRole("link", { name: "Répondre", exact: true }).first()).toBeInViewport();
  await expect(page.getByRole("heading", { level: 1, name: "Mails" })).toBeInViewport();
  const before = await reader.boundingBox();
  await page
    .getByRole("button", { name: /^Ada Recette.* — ouvrir la fiche$/ })
    .first()
    .click();
  const card = page.getByRole("dialog", { name: /Ada Recette/ });
  await expect(card).toBeVisible();
  expect(await reader.boundingBox()).toEqual(before);
  await capture("mail-et-fiche");
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  expect(await reader.boundingBox()).toEqual(before);
  await expect(page).toHaveURL(new RegExp(`fil=${mails.ada}`));
});

test("clic droit sur B pendant la lecture de A : A reste ouvert, B reste non lu", async () => {
  await page.goto(`/mails?compte=e2e-10d&fil=${mails.ada}`);
  await page.locator(".conv-row").filter({ hasText: "Lettre en tableau large" }).click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`fil=${mails.ada}`));
  await expect(page.getByRole("region", { name: "Lecture" })).toContainText(SUBJECT);
  expect((await pool.query(`SELECT is_read FROM mail_messages WHERE item_id = $1`, [mails.large])).rows[0].is_read).toBe(false);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
});

const screens = (): [string, string][] => [
  ["aujourdhui", "/"],
  ["mails", `/mails?compte=e2e-10d&fil=${mails.ada}`],
  ["mail-sans-objet", `/mails?compte=e2e-10d&fil=${mails["sans-objet"]}`],
  ["mail-large", `/mails?compte=e2e-10d&fil=${mails.large}`],
  ["messages", "/messages?periode=24h"],
  ["messages-conversations", "/messages?plateforme=WhatsApp"],
  ["annuaire", `/contacts?etiquette=${TAG}`],
  ["annuaire-liste", `/contacts?etiquette=${TAG}&affichage=liste`],
  ["fiche", `/contacts/${people.ada}`],
  ["fiche-relationnelle", `/contacts/${people.ada}?fiche=relationnelle`],
  ["fiche-nom-long", `/contacts/${people.long}`],
  ["reseau", "/contacts/reseau"],
  ["chemins", `/contacts/reseau/chemins?de=moi&vers=${people.bo}`],
  ["carte", "/contacts/carte"],
  ["relations", "/contacts/relations"],
  ["preparation", `/agenda/evenements/${eventId}/preparer`],
];

for (const width of [1440, 1280, 1024, 768, 390])
  test(`à ${width} px, aucun écran de la communication ne déborde ni n'est coupé`, async () => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
    const wide: string[] = [];
    for (const [name, path] of screens()) {
      await page.goto(path);
      // Un titre de premier niveau, et un seul, à toutes les largeurs.
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      const extra = await overflow();
      if (extra > 0) wide.push(`${name} : +${extra} px`);
      wide.push(...(await squeezed()).map((problem) => `${name}, ${problem}`));
      if (width === 390 || width === 1440) await expectNoA11yViolations(page);
      await capture(`${name}-${width}`);
    }
    expect(wide).toEqual([]);
  });

test("sur téléphone, les trois vues de la fiche tiennent chacune dans leur case", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/contacts/${people.ada}`);
  const links = page.getByRole("navigation", { name: "Vue de la fiche" }).getByRole("link");
  await expect(links).toHaveCount(3);
  expect(await links.evaluateAll((all) => all.filter((a) => a.scrollWidth > a.clientWidth).map((a) => a.textContent))).toEqual([]);
});

test("agrandi à 200 %, tout reste lisible sans défilement horizontal", async () => {
  test.setTimeout(180_000);
  // Un zoom de 200 % sur un écran de 1 280 px laisse 640 px CSS de large (critère WCAG 1.4.10, avec 1.4.4).
  await page.setViewportSize({ width: 640, height: 450 });
  const wide: string[] = [];
  for (const [name, path] of screens()) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    const extra = await overflow();
    if (extra > 0) wide.push(`${name} : +${extra} px`);
  }
  expect(wide).toEqual([]);
});

test("thème sombre et mouvement réduit : contrastes tenus sur chaque écran", async () => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  for (const [name, path] of screens()) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expectNoA11yViolations(page);
    await capture(`${name}-sombre`);
  }
  await page.emulateMedia({ colorScheme: "light", reducedMotion: null });
});

test("sans session, une adresse directe ne montre ni nom, ni contenu", async ({ browser }) => {
  const anonymous = await browser.newContext({ baseURL: E2E_BASE_URL });
  for (const [, path] of screens()) {
    const body = await (await anonymous.request.get(path)).text();
    expect(body).not.toMatch(/Ada Recette|Plutôt 11 h|programme fictif|Café fictif/);
  }
  for (const path of [
    `/api/contacts/annuaire?q=ada`,
    "/api/contacts/relations",
    "/api/contacts/reseau",
    `/api/agenda/preparation?id=${eventId}`,
  ])
    expect([401, 403, 404, 405]).toContain((await anonymous.request.get(path)).status());
  await anonymous.close();
});
