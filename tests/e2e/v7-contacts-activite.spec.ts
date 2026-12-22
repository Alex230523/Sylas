import { expect, test, type Page } from "@playwright/test";
import { createPerson } from "../../src/domains/crm/people";
import { createItem } from "../../src/lib/items/items";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 06B : l'activité de la fiche contact et « Je l'ai croisé » (C6). Des personnes et un
 * rendez-vous fictifs, écrits en base ; rien ne part vers iCloud ni vers le calendrier.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let eventId = "";
const people: Record<string, string> = {};
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-contacts-activite-${name}.png`, fullPage: true })
    : Promise.resolve();
const outboxes = async () =>
  Number(
    (await pool.query<{ n: string }>("SELECT (SELECT count(*) FROM calendar_outbox) + (SELECT count(*) FROM crm_contact_outbox) AS n"))
      .rows[0]!.n,
  );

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
  for (const [name, email] of [
    ["Lina", "lina-06b@example.test"],
    ["Milo", "milo-06b@example.test"],
  ] as const)
    people[name] = (
      await createPerson(
        pool,
        { givenName: name, familyName: "Croisée (e2e-06b)", inICloud: false, emails: [{ label: "perso", value: email }] },
        "owner",
      )
    ).id;
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('cal-e2e-06b', 'icloud-caldav', 'Agenda fictif (e2e-06b)', false, '{}')
     ON CONFLICT DO NOTHING`,
  );
  const calendar = (
    await pool.query<{ id: string }>(
      `INSERT INTO calendars (connector_id, remote_url, display_name) VALUES ('cal-e2e-06b', 'https://cal.example.test/e2e-06b/', 'Fictif (e2e-06b)')
       ON CONFLICT (connector_id, remote_url) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`,
    )
  ).rows[0]!.id;
  eventId = (await createItem(pool, { kind: "event", title: "Atelier croisé (e2e-06b)" }, "owner")).id;
  const start = new Date(Date.now() - 3 * 3_600_000);
  start.setUTCMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 3_600_000);
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    `UID:e2e-06b-${eventId}`,
    "DTSTAMP:20260101T000000Z",
    "ATTENDEE;PARTSTAT=ACCEPTED:mailto:lina-06b@example.test",
    "ATTENDEE;PARTSTAT=ACCEPTED:mailto:milo-06b@example.test",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  await pool.query(
    `INSERT INTO calendar_events (item_id, calendar_id, href, uid, ics, starts_at, ends_at, location, recurring)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'Salle des fêtes fictive', false)`,
    [eventId, calendar, `/e2e-06b/${eventId}.ics`, `e2e-06b-${eventId}`, ics, start, end],
  );
  await pool.query("INSERT INTO calendar_occurrences (event_item_id, starts_at, ends_at, all_day) VALUES ($1, $2, $3, false)", [
    eventId,
    start,
    end,
  ]);
});

test.afterAll(async () => {
  await pool
    ?.query(
      `DELETE FROM crm_encounters x WHERE EXISTS (SELECT 1 FROM crm_encounter_people p WHERE p.encounter_id = x.id AND p.person_id = ANY($1::uuid[]))`,
      [Object.values(people)],
    )
    .catch(() => {});
  await pool?.query("DELETE FROM items WHERE id = ANY($1::uuid[])", [[eventId, ...Object.values(people)].filter(Boolean)]).catch(() => {});
  await pool?.query("DELETE FROM calendars WHERE connector_id = 'cal-e2e-06b'").catch(() => {});
  await pool?.query("DELETE FROM connectors WHERE id = 'cal-e2e-06b'").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const activity = () => page.locator("#activite");

test("sans rencontre : « Aucune rencontre confirmée » ; « Je l'ai croisé » lit l'agenda sans rien cocher d'office", async () => {
  const before = await outboxes();
  await page.goto(`/contacts/${people.Lina}`);
  await expect(activity().getByRole("region", { name: "Dernière rencontre confirmée" })).toContainText("Aucune rencontre confirmée");
  await activity().getByRole("button", { name: "Je l'ai croisé" }).click();
  const dialog = page.getByRole("dialog", { name: "Je l'ai croisé" });
  await expect(dialog.getByRole("radio", { name: /Atelier croisé \(e2e-06b\)/ })).toBeChecked();
  await expect(dialog.getByLabel("Lieu (facultatif)")).toHaveValue("Salle des fêtes fictive");
  await expect(dialog.getByRole("checkbox", { name: "Milo Croisée (e2e-06b)" })).not.toBeChecked();
  await expect(dialog.getByText("Un créneau prévu ne prouve ni la durée réelle ni la présence")).toBeVisible();
  await expectNoA11yViolations(page);
  await capture("dialogue");
  await dialog.getByLabel("Motif (facultatif)").fill("Préparer le tournoi");
  await dialog.getByRole("button", { name: "Noter la rencontre" }).click();
  await expect(dialog).toBeHidden();
  const highlight = activity().getByRole("region", { name: "Dernière rencontre confirmée" });
  await expect(highlight).toContainText("Salle des fêtes fictive");
  await expect(highlight).toContainText("Préparer le tournoi");
  await expect(highlight.getByRole("link", { name: /Voir la preuve/ })).toHaveAttribute("href", `/agenda/evenements/${eventId}`);
  const presence = await pool.query("SELECT presence, met FROM calendar_participants WHERE event_item_id = $1 AND person_item_id = $2", [
    eventId,
    people.Lina,
  ]);
  expect(presence.rows[0]).toEqual({ presence: "onsite", met: "met" });
  expect(await outboxes()).toBe(before);
  await capture("rencontre");
});

test("même moment pour une autre personne : on propose de rejoindre la rencontre déjà notée", async () => {
  await page.goto(`/contacts/${people.Milo}`);
  await activity().getByRole("button", { name: "Je l'ai croisé" }).click();
  const dialog = page.getByRole("dialog", { name: "Je l'ai croisé" });
  const nearby = dialog.getByRole("group", { name: /Une rencontre est déjà notée/ });
  await expect(nearby).toContainText("Lina Croisée (e2e-06b)");
  await expect(dialog.getByRole("button", { name: "Noter la rencontre" })).toBeDisabled();
  await nearby.getByRole("radio", { name: /Lina Croisée/ }).check();
  await dialog.getByRole("button", { name: "Rejoindre cette rencontre" }).click();
  await expect(dialog).toBeHidden();
  await expect(activity().getByRole("region", { name: "Dernière rencontre confirmée" })).toContainText("Salle des fêtes fictive");
  expect(
    (
      await pool.query("SELECT count(DISTINCT encounter_id)::int AS n FROM crm_encounter_people WHERE person_id = ANY($1::uuid[])", [
        Object.values(people),
      ])
    ).rows[0].n,
  ).toBe(1);
});

test("l'onglet Activité filtre par type ; l'événement n'est raconté qu'une fois", async () => {
  await page.goto(`/contacts/${people.Lina}?onglet=activite`);
  const form = activity().getByRole("form", { name: "Filtrer l'activité" });
  await form.getByLabel("Type").selectOption("rencontres");
  await form.getByRole("button", { name: "Filtrer" }).click();
  await expect(page).toHaveURL(/activite-type=rencontres/);
  const list = activity().getByRole("list", { name: "Activité, du plus récent au plus ancien" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("Rencontre (avec 1 autre)");
  await expectNoA11yViolations(page);
});
