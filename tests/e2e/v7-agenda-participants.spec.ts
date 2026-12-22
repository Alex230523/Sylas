import { expect, test, type Page } from "@playwright/test";
import { createPerson } from "../../src/domains/crm/people";
import { createItem } from "../../src/lib/items/items";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 06 : la section Participants d'un événement (C8). Un calendrier et des invités fictifs,
 * écrits en base : aucun serveur de calendrier en jeu, et rien ne doit partir vers lui.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let eventId = "";
const people: Record<string, string> = {};
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-agenda-participants-${name}.png`, fullPage: true })
    : Promise.resolve();
const outboxes = async () =>
  Number(
    (await pool.query<{ n: string }>("SELECT (SELECT count(*) FROM calendar_outbox) + (SELECT count(*) FROM crm_contact_outbox) AS n"))
      .rows[0]!.n,
  );
const stored = async (personId: string) =>
  (
    await pool.query<{ invitation: string; presence: string; met: string }>(
      "SELECT invitation, presence, met FROM calendar_participants WHERE event_item_id = $1 AND person_item_id = $2",
      [eventId, personId],
    )
  ).rows[0];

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
    ["Ana", "ana-06@example.test"],
    ["Ben", "ben-06@example.test"],
    ["Dia", "dia-06@example.test"],
    ["Gus", null],
  ] as const)
    people[name] = (
      await createPerson(
        pool,
        {
          givenName: name,
          familyName: "Participante (e2e-06)",
          inICloud: false,
          ...(email ? { emails: [{ label: "perso", value: email }] } : {}),
        },
        "owner",
      )
    ).id;
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('cal-e2e-06', 'icloud-caldav', 'Agenda fictif (e2e-06)', false, '{}')
     ON CONFLICT DO NOTHING`,
  );
  const calendar = (
    await pool.query<{ id: string }>(
      `INSERT INTO calendars (connector_id, remote_url, display_name) VALUES ('cal-e2e-06', 'https://cal.example.test/e2e-06/', 'Fictif (e2e-06)')
       ON CONFLICT (connector_id, remote_url) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`,
    )
  ).rows[0]!.id;
  const item = await createItem(pool, { kind: "event", title: "Atelier fictif (e2e-06)" }, "owner");
  eventId = item.id;
  const start = new Date(Date.now() - 26 * 3_600_000);
  start.setUTCMinutes(0, 0, 0);
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    `UID:e2e-06-${eventId}`,
    "DTSTAMP:20260101T000000Z",
    "SUMMARY:Atelier fictif (e2e-06)",
    "ATTENDEE;PARTSTAT=ACCEPTED:mailto:ana-06@example.test",
    "ATTENDEE;PARTSTAT=DECLINED:mailto:ben-06@example.test",
    "ATTENDEE;PARTSTAT=ACCEPTED:mailto:dia-06@example.test",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  await pool.query(
    `INSERT INTO calendar_events (item_id, calendar_id, href, uid, ics, starts_at, ends_at, location, recurring)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'Salle fictive', false)`,
    [eventId, calendar, `/e2e-06/${eventId}.ics`, `e2e-06-${eventId}`, ics, start, new Date(start.getTime() + 2 * 3_600_000)],
  );
});

test.afterAll(async () => {
  await pool?.query("DELETE FROM items WHERE id = ANY($1::uuid[])", [[eventId, ...Object.values(people)].filter(Boolean)]).catch(() => {});
  await pool?.query("DELETE FROM calendars WHERE connector_id = 'cal-e2e-06'").catch(() => {});
  await pool?.query("DELETE FROM connectors WHERE id = 'cal-e2e-06'").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const panel = () => page.locator("#participants");
const toConfirm = () => panel().getByRole("region", { name: "À confirmer après l'événement" });

test("les invités du calendrier sont proposés avec leur réponse ; « à confirmer » ne retient pas qui a refusé", async () => {
  await page.goto(`/agenda/evenements/${eventId}`);
  await expect(panel().getByRole("heading", { name: "Participants" })).toBeVisible();
  const table = panel().getByRole("table", { name: "Participants de l'occurrence" });
  await expect(table.getByRole("row")).toHaveCount(4);
  await expect(panel().getByLabel("Réponse à l'invitation — Ana Participante (e2e-06)")).toHaveValue("accepted");
  await expect(panel().getByLabel("Réponse à l'invitation — Ben Participante (e2e-06)")).toHaveValue("declined");
  await expect(panel().getByLabel("Rencontre — Ana Participante (e2e-06)")).toBeDisabled();
  await expect(toConfirm().getByRole("checkbox", { name: /Participante/ })).toHaveCount(2);
  await expect(toConfirm()).not.toContainText("Ben");
  expect(await stored(people.Ana!)).toBeUndefined();
  await expectNoA11yViolations(page);
  await capture("propose");
});

test("relevé en lot avec une exception, puis une présence à distance qui ne peut pas être une rencontre", async () => {
  const before = await outboxes();
  await page.goto(`/agenda/evenements/${eventId}`);
  await toConfirm().getByRole("checkbox", { name: /Dia/ }).uncheck();
  await toConfirm().getByRole("checkbox", { name: "Je les ai aussi croisés sur place" }).check();
  await toConfirm().getByRole("button", { name: "Présents sur place" }).click();
  await expect(panel().getByText("1 présence relevée.")).toBeVisible();
  await expect.poll(() => stored(people.Ana!)).toMatchObject({ presence: "onsite", met: "met" });
  expect(await stored(people.Dia!)).toBeUndefined();
  await expect(panel().getByLabel("Rencontre — Ana Participante (e2e-06)")).toHaveValue("met");

  await panel().getByLabel("Présence effective — Dia Participante (e2e-06)").selectOption("remote");
  await expect.poll(() => stored(people.Dia!)).toMatchObject({ presence: "remote", met: "unknown", invitation: "accepted" });
  await expect(panel().getByLabel("Rencontre — Dia Participante (e2e-06)")).toBeDisabled();
  expect(await outboxes()).toBe(before);
});

test("ajouter une personne sans l'inviter : elle est consignée, et rien ne part", async () => {
  const before = await outboxes();
  await page.goto(`/agenda/evenements/${eventId}`);
  const form = panel().getByRole("form", { name: "Ajouter un participant" });
  await form.getByLabel("Ajouter une personne (sans l'inviter)").fill("Gus Partic");
  await form.getByRole("button", { name: /Choisir Gus/ }).click();
  await form.getByLabel("Présence").selectOption("onsite");
  await form.getByRole("button", { name: "Ajouter" }).click();
  await expect.poll(() => stored(people.Gus!)).toMatchObject({ invitation: "none", presence: "onsite", met: "unknown" });
  await expect(panel().getByLabel("Rencontre — Gus Participante (e2e-06)")).toBeEnabled();
  expect(await outboxes()).toBe(before);
  await expectNoA11yViolations(page);
  await capture("consigne");
});
