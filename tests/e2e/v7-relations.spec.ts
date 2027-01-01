import { expect, test, type Page } from "@playwright/test";
import { createLocalEvent } from "../../src/domains/calendar/events";
import { syncCalendarList } from "../../src/domains/calendar/calendars";
import { addInteractionNote } from "../../src/domains/crm/interactions";
import { createPerson } from "../../src/domains/crm/people";
import { createPool, withTransaction, type Pool } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { linkItems } from "../../src/lib/items/links";
import { addDays, localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 10C : relations à entretenir (proposé, activé, reporté, désactivé), cadeau collectif relié à
 * une dépense existante, historique des changements, préparation d'un rendez-vous. Données fictives ; rien ne part.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let lou = "";
let eventId = "";
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-relations-${name}.png`, fullPage: true });
};
const noOverflow = async () =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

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
  const today = localDate();
  const born = addDays(today, 30);
  const person = await createPerson(
    pool,
    {
      givenName: "Lou",
      familyName: "Relation (e2e-10c)",
      inICloud: false,
      important: true,
      jobTitle: "Animatrice",
      birthday: { month: Number(born.slice(5, 7)), day: Number(born.slice(8, 10)) },
      giftIdeas: "Un plaid",
    },
    "owner",
  );
  lou = person.id;
  await addInteractionNote(
    pool,
    lou,
    { kind: "call", occurredAt: new Date(Date.now() - 100 * 86_400_000).toISOString(), note: "Appel fictif" },
    "owner",
  );
  await pool.query(`INSERT INTO connectors (id, kind, label, enabled) VALUES ('e2e-10c', 'demo-calendar', 'Fictif 10c', false)`);
  await withTransaction(pool, (client) =>
    syncCalendarList(
      client,
      "e2e-10c",
      [{ url: "https://calendrier.example.test/10c/", displayName: "Agenda 10c", color: null, ctag: null }],
      { writable: true, actor: "system" },
    ),
  );
  const calendarId = (await pool.query<{ id: string }>(`SELECT id FROM calendars WHERE connector_id = 'e2e-10c'`)).rows[0]!.id;
  const event = await createLocalEvent(
    pool,
    { title: "Point animation (e2e-10c)", startDate: addDays(today, 3), startTime: "11:00", durationMinutes: 45, calendarId },
    "owner",
  );
  eventId = event.id;
  await linkItems(pool, { fromItemId: event.id, toItemId: lou, relation: "involves" }, "owner");
  const tx = await createItem(pool, { kind: "transaction", title: "Boutique du plaid", source: "e2e-10c", externalId: "tx-10c" }, "owner");
  await pool.query(
    `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, fingerprint)
     VALUES ($1, 'e2e-10c', 'tx-10c', 'compte', $2, -6000, 'x')`,
    [tx.id, today],
  );
});

test.afterAll(async () => {
  await pool?.query("DELETE FROM connectors WHERE id = 'e2e-10c'").catch(() => {});
  await pool?.query("UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-10c)%' AND archived_at IS NULL").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("un rythme proposé reste inactif, puis s'active, se reporte et se désactive", async () => {
  await page.goto("/contacts");
  await page.getByRole("navigation", { name: "Raccourcis des contacts" }).getByRole("link", { name: "Relations à entretenir" }).click();
  await expect(page.getByRole("heading", { name: "Relations à entretenir", level: 1 })).toBeVisible();
  const proposed = page.getByRole("region", { name: /^Rythmes proposés/ });
  const card = proposed.getByRole("listitem").filter({ hasText: "Lou Relation" });
  await expect(card.getByText("Proposé, inactif")).toBeVisible();
  await expectNoA11yViolations(page);
  await card.getByText(/^Activer un rappel/).click();
  await card.getByRole("combobox", { name: "Rythme", exact: true }).selectOption("60");
  await card.getByRole("button", { name: "Activer", exact: true }).click();

  const due = page
    .getByRole("region", { name: /^À reprendre/ })
    .getByRole("listitem")
    .filter({ hasText: "Lou Relation" });
  await expect(due.getByText("À reprendre", { exact: true })).toBeVisible();
  await capture("liste-1440");

  // Aujourd'hui › À traiter : une ligne, avec un filtre ; rien ne contacte Lou.
  await page.goto("/?moment=journee");
  const todo = page.locator("#attente");
  await todo.getByRole("button", { name: /^Relations/ }).click();
  await expect(todo.getByRole("list", { name: "Relations", exact: true })).toContainText("Lou Relation");
  await expectNoA11yViolations(page);

  await page.goto("/contacts/relations");
  await due.getByRole("button", { name: /Dans deux semaines/ }).click();
  const followed = page
    .getByRole("region", { name: /^Suivies/ })
    .getByRole("listitem")
    .filter({ hasText: "Lou Relation" });
  await expect(followed.getByText("Reporté", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow();
  await expectNoA11yViolations(page);
  await capture("liste-390");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await followed.getByText(/^Régler ce rappel/).click();
  await followed.getByRole("button", { name: /^Désactiver/ }).click();
  await expect(proposed.getByRole("listitem").filter({ hasText: "Lou Relation" })).toBeVisible();
});

test("cadeau : l'idée notée est suivie, collective, reliée à une dépense déjà relevée, puis offerte", async () => {
  await page.goto(`/contacts/${lou}?onglet=relation`);
  const gifts = page.getByRole("region", { name: /^Cadeaux/ });
  await expect(gifts.getByText(/année de naissance inconnue/)).toBeVisible();
  await gifts.getByRole("button", { name: "Suivre ce cadeau : Un plaid" }).click();
  const gift = gifts.getByRole("list", { name: "Cadeaux" }).getByRole("listitem").filter({ hasText: "Un plaid" }).first();
  await expect(gift.getByText("Idée", { exact: true })).toBeVisible();
  await gift.getByText("Modifier Un plaid").click();
  await gift.getByLabel("Budget prévu en euros (facultatif)").fill("60");
  await gift.getByLabel("Cadeau collectif").check();
  await gift.getByRole("button", { name: "Enregistrer" }).click();
  await gift.getByText(/^Contributions \(0\)/).click();
  const form = gift.getByRole("form", { name: "Ajouter une contribution à Un plaid" });
  await form.getByLabel("De qui").fill("Sacha Discret");
  await form.getByLabel("Montant en euros").fill("12,50");
  await form.getByLabel("Privée : jamais dans le récapitulatif").check();
  await form.getByRole("button", { name: "Noter la contribution" }).click();
  await expect(gift.getByRole("list", { name: "Contributions à Un plaid" })).toContainText("Sacha Discret");
  await expect(gift.locator("pre")).toContainText("Liste partielle.");
  await expect(gift.locator("pre")).not.toContainText("Sacha");

  const rows = async () => (await pool.query(`SELECT 1 FROM finance_transactions`)).rowCount;
  const before = await rows();
  await gift.getByRole("button", { name: "Relier une dépense à Un plaid" }).click();
  await gift.getByRole("button", { name: "Relier Boutique du plaid" }).click();
  await expect(gift.getByRole("link", { name: "Boutique du plaid" })).toBeVisible();
  await expect(gift.getByText(/47,50/)).toBeVisible();
  expect(await rows()).toBe(before);
  await expectNoA11yViolations(page);
  await capture("cadeaux-1440");
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow();
  await expectNoA11yViolations(page);
  await capture("cadeaux-390");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await gift.getByRole("button", { name: "Offert : Un plaid", exact: true }).click();
  await expect(gift.getByText("Offert", { exact: true })).toBeVisible();
});

test("changements : un poste modifié et un déménagement noté, sans adresse", async () => {
  await page.request.patch(`/api/people/${lou}`, {
    data: { jobTitle: "Coordinatrice" },
    headers: { origin: E2E_BASE_URL },
  });
  await page.goto(`/contacts/${lou}?onglet=activite&changements=poste#changements`);
  const panel = page.getByRole("region", { name: /^Changements/ });
  const list = panel.getByRole("list", { name: /^Changements, du plus récent/ });
  await expect(list).toContainText("Animatrice");
  await expect(list).toContainText("Coordinatrice");
  await panel.getByText("Noter un changement", { exact: true }).click();
  const form = panel.getByRole("form", { name: "Noter un changement" });
  await form.getByLabel("Quoi").selectOption("move");
  await form.getByLabel("Date du fait").fill("2026-05-02");
  await form.getByRole("button", { name: "Noter" }).click();
  await expect(panel.getByText(/Changement noté/)).toBeVisible();
  await panel.getByRole("link", { name: "Coordonnées" }).click();
  await expect(list).toContainText("Déménagement");
  await expectNoA11yViolations(page);
  await capture("changements-1440");
});

test("préparer un rendez-vous : personnes, dernier échange, objectif privé gardé pour cette date", async () => {
  await page.goto(`/agenda/evenements/${eventId}`);
  await page.getByRole("link", { name: "Préparer", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Préparer : Point animation (e2e-10c)", level: 1 })).toBeVisible();
  const people = page.getByRole("region", { name: /^Personnes prévues/ });
  await expect(people).toContainText("Coordinatrice");
  await expect(people).toContainText("Appel noté");
  await page.getByLabel("Ce que tu veux obtenir de ce rendez-vous").fill("Fixer les dates");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Objectif enregistré.")).toBeVisible();
  // La confirmation reste après le rafraîchissement de la page (elle disparaissait avec le formulaire recréé).
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("Objectif enregistré.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Ce que tu veux obtenir de ce rendez-vous")).toHaveValue("Fixer les dates");
  await expectNoA11yViolations(page);
  await capture("preparer-1440");
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow();
  await expectNoA11yViolations(page);
  await capture("preparer-390");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expectNoA11yViolations(page);
  await capture("preparer-nuit-390");
  await page.emulateMedia({ colorScheme: "light" });
});
