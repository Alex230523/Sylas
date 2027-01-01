import { expect, test, type Page } from "@playwright/test";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { addDays, localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";
import { moreAction } from "../support/messages-actions";

/**
 * Communication V7, étape 17A (MSG6) : à partir de dix non-lus, « Résumer les messages non lus » au séparateur ;
 * « Rattraper » choisit la période ; chaque point mène à son message ; le résumé dit les changements et les demandes.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let tokenId = "";
let token = "";
const TITLE = "Tournoi fictif (e2e-17a)";
const KEY = 70_000_000;
let seq = 0;
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-rattraper-${name}.png` })
    : Promise.resolve();
const relay = (items: { text: string; minutes: number; outgoing?: boolean }[]) =>
  page.request.post("/api/capture/messages", {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      version: 2,
      platform: "WhatsApp",
      account: "compte-e2e-17a",
      chats: [{ id: "e2e-17a", type: "group", title: TITLE }],
      items: items.map((i) => ({
        chat: "e2e-17a",
        id: `r${++seq}`,
        outgoing: i.outgoing ?? false,
        sender: i.outgoing ? "Alex" : seq % 2 ? "Lou Fictive" : "Noa Fictif",
        timestamp: new Date(Date.now() - i.minutes * 60_000).toISOString(),
        sortKey: String(KEY + seq),
        text: i.text,
      })),
    },
  });
const unread = async () =>
  (
    await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM message_entries e JOIN message_threads t ON t.id = e.thread_id
        WHERE e.direction = 'in' AND (t.read_sort_key IS NULL OR e.sort_key > t.read_sort_key)
          AND EXISTS (SELECT 1 FROM message_entries f WHERE f.thread_id = t.id AND f.sort_key = $1)`,
      [String(KEY + 1).padStart(40, "0")],
    )
  ).rows[0]!.n;
const dialog = () => page.getByRole("dialog", { name: "Rattraper la conversation" });
const card = () => page.getByRole("region", { name: "Derniers messages reçus" }).getByRole("listitem").filter({ hasText: TITLE }).first();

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
  const created = await createCaptureToken(pool, { label: "Relève (e2e-17a)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  token = created.token;
  const response = await relay([
    { text: "On propose 10 h pour la salle.", minutes: 60 },
    { text: "Plutôt 11 h, elle est prise avant.", minutes: 55 },
    ...["Parfait.", "Ok pour moi.", "Super.", "Je prends le café.", "Merci !", "Bien reçu."].map((text, i) => ({ text, minutes: 50 - i })),
    { text: "C'est décidé : on prend les maillots bleus.", minutes: 40 },
    { text: "Lou, tu apportes les ballons ?", minutes: 35 },
    { text: "Alex, tu confirmes la semaine prochaine ?", minutes: 30 },
  ]);
  expect(response.ok()).toBe(true);
});
test.afterAll(async () => {
  await pool
    ?.query(`DELETE FROM message_threads t WHERE EXISTS (SELECT 1 FROM message_entries e WHERE e.thread_id = t.id AND e.sort_key = $1)`, [
      String(KEY + 1).padStart(40, "0"),
    ])
    .catch(() => {});
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("le résumé dit ce qui a changé et ce qui est demandé, et mène au message exact", async () => {
  await page.goto("/messages?periode=24h");
  const points = card().getByRole("list", { name: `À retenir de ${TITLE}` });
  await expect(points.getByRole("listitem")).toHaveCount(2);
  await expect(points).toContainText("L'heure est passée de 10 h à 11 h.");
  await expect(points).toContainText("On te demande : Alex, tu confirmes la semaine prochaine ?");
  await expect(points).not.toContainText("ballons");
  await expectNoA11yViolations(page);
  await capture("resume");
  expect(await unread()).toBe(11);
  await page.getByRole("button", { name: /^\d+ changements?$/ }).click();
  await expect(card()).toBeVisible();
  await points.getByRole("link", { name: /L'heure est passée/ }).click();
  await expect(page.getByRole("log", { name: `Messages de ${TITLE}` })).toBeVisible();
  await expect(page.locator('[data-target="true"]')).toContainText("Plutôt 11 h");
});

test("onze non-lus : la proposition au séparateur, les quatre rubriques, retour au message", async () => {
  await page.getByRole("button", { name: "Résumer les 11 messages non lus" }).click();
  await expect(dialog()).toContainText("11 messages reçus");
  await expect(dialog().getByRole("region", { name: "Demandes" })).toContainText("En attente de ta réponse");
  await expect(dialog().getByRole("region", { name: "Demandes" }).getByRole("listitem")).toHaveCount(1);
  await expect(dialog().getByRole("region", { name: "Changements" })).toContainText("L'heure est passée de 10 h à 11 h.");
  await expect(dialog().getByRole("region", { name: "Décisions" })).toContainText("maillots bleus");
  await expectNoA11yViolations(page);
  await capture("fenetre");
  await dialog()
    .getByRole("button", { name: /^Voir ce qui était dit avant/ })
    .click();
  await expect(dialog()).toBeHidden();
  await expect(page.locator('[data-target="true"]')).toContainText("On propose 10 h");
});

test("période au choix ; un message arrivé pendant la lecture se signale sans entrer dans le lot", async () => {
  await moreAction(page, "Rattraper");
  await dialog().getByRole("combobox", { name: "Période" }).selectOption({ label: "Entre deux dates" });
  await expect(dialog()).toContainText("Choisis deux dates");
  await dialog().getByLabel("Du", { exact: true }).fill("2020-01-01");
  await dialog().getByLabel("Au", { exact: true }).fill("2020-01-02");
  await expect(dialog()).toContainText("Aucun message sur cette période.");
  // D'hier à aujourd'hui, pas « Ce mois » : le 1er du mois juste après minuit, les messages d'il y a une heure
  // sont du mois d'avant.
  await dialog().getByLabel("Du", { exact: true }).fill(addDays(localDate(), -1));
  await dialog().getByLabel("Au", { exact: true }).fill(localDate());
  await expect(dialog().getByRole("status").first()).toContainText("reçus");

  // Téléphone, thème sombre.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expectNoA11yViolations(page);
  await capture("telephone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Tout redevient non lu ; un message arrive derrière la fenêtre, puis le lot affiché est marqué lu : lui seul reste non lu.
  await pool.query(
    `UPDATE message_threads t SET read_sort_key = NULL WHERE EXISTS (SELECT 1 FROM message_entries e WHERE e.thread_id = t.id AND e.sort_key = $1)`,
    [String(KEY + 1).padStart(40, "0")],
  );
  await dialog().getByRole("combobox", { name: "Période" }).selectOption({ label: "Aujourd'hui" });
  await dialog().getByRole("combobox", { name: "Période" }).selectOption({ label: "Ce mois" });
  await expect(dialog().getByRole("button", { name: /^Marquer les \d+ messages comme lus$/ })).toBeVisible();
  expect((await relay([{ text: "Arrivé derrière la fenêtre.", minutes: 25 }])).ok()).toBe(true);
  await dialog()
    .getByRole("button", { name: /^Marquer les \d+ messages comme lus$/ })
    .click();
  await expect(dialog()).toContainText("De nouveaux messages sont arrivés depuis.");
  await page.waitForTimeout(1500);
  expect(await unread()).toBe(1);
  await page.keyboard.press("Escape");
  await page.goto("/taches");
});

test("marquer lu s'arrête au lot présenté, et annonce les messages plus anciens qu'il emporterait", async () => {
  await pool.query(
    `UPDATE message_threads t SET read_sort_key = NULL WHERE EXISTS (SELECT 1 FROM message_entries e WHERE e.thread_id = t.id AND e.sort_key = $1)`,
    [String(KEY + 1).padStart(40, "0")],
  );
  expect(
    (
      await relay([
        { text: "J'y serai.", minutes: 20, outgoing: true },
        { text: "Merci de répondre au club.", minutes: 10 },
      ])
    ).ok(),
  ).toBe(true);
  // Sans ouverture volontaire de la conversation, rien ne la marque lue entre-temps.
  const thread = (
    await pool.query<{ id: string }>(`SELECT thread_id AS id FROM message_entries WHERE sort_key = $1`, [String(KEY + 1).padStart(40, "0")])
  ).rows[0]!.id;
  const lot = await (await page.request.get(`/api/messages/fils/${thread}/rattraper?depuis=reponse`)).json();
  expect(lot).toMatchObject({ incoming: 1, olderUnread: 12 });
  expect(lot.unread).toHaveLength(1);
  expect((await relay([{ text: "Arrivé depuis.", minutes: 1 }])).ok()).toBe(true);
  const done = await page.request.post("/api/messages/resume/lu", { data: { entryIds: lot.unread }, headers: { origin: E2E_BASE_URL } });
  expect(done.ok()).toBe(true);
  expect(await unread()).toBe(1);
});
