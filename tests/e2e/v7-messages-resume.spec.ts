import { expect, test, type Page } from "@playwright/test";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 05D : le résumé « Derniers messages reçus » (MSG6) à l'ouverture de Messages. Une relève
 * fictive par le jeton « Messages » : une carte par fil, ce qui attend Alex d'abord, filtre, repère de dernière
 * consultation, aller-retour avec une conversation sans perdre le lot ni le filtre, marquage limité au lot.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let tokenId = "";
let token = "";
const salle = "Salle du tournoi (e2e-05d)";
const noe = "Noé Résumé (e2e-05d)";
let seq = 0;
/** Le premier message relevé (la salle) : sa clé retrouve le fil, dont le titre est chiffré en base. */
const FIRST_SALLE_KEY = String(20_000_001).padStart(40, "0");
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-messages-resume-${name}.png`, fullPage: true })
    : Promise.resolve();

const relay = (items: { chat: string; text: string; outgoing?: boolean; minutesAgo?: number }[]) =>
  page.request.post("/api/capture/messages", {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      version: 2,
      platform: "WhatsApp",
      account: "compte-e2e-05d",
      chats: [
        { id: "e2e-05d-salle", type: "group", title: salle },
        { id: "e2e-05d-noe", type: "single", title: noe },
      ],
      items: items.map((i) => {
        seq++;
        return {
          chat: i.chat,
          id: `m${seq}`,
          outgoing: i.outgoing ?? false,
          sender: i.outgoing ? "Alex" : i.chat === "e2e-05d-noe" ? noe : seq % 2 ? "Lou Fictive" : "Sam Fictif",
          timestamp: new Date(Date.now() - (i.minutesAgo ?? 0) * 60_000).toISOString(),
          sortKey: String(20_000_000 + seq),
          text: i.text,
        };
      }),
    },
  });
const unreadOfSalle = async () =>
  (
    await pool.query<{ unread: number }>(
      `SELECT (SELECT count(*)::int FROM message_entries u WHERE u.thread_id = t.id AND u.direction = 'in'
                 AND (t.read_sort_key IS NULL OR u.sort_key > t.read_sort_key)) AS unread
         FROM message_threads t WHERE EXISTS (SELECT 1 FROM message_entries e WHERE e.thread_id = t.id AND e.sort_key = $1)`,
      [FIRST_SALLE_KEY],
    )
  ).rows[0]?.unread;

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
  const created = await createCaptureToken(pool, { label: "Relève (e2e-05d)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  token = created.token;
  const response = await relay([
    { chat: "e2e-05d-salle", text: "On propose 10 h pour la salle.", minutesAgo: 50 },
    { chat: "e2e-05d-salle", text: "Plutôt 11 h, elle est prise avant.", minutesAgo: 45 },
    { chat: "e2e-05d-salle", text: "Réservé à 11 h.", minutesAgo: 40 },
    { chat: "e2e-05d-salle", text: "Alex, tu confirmes avant vendredi ?", minutesAgo: 35 },
    { chat: "e2e-05d-noe", text: "Tu as reçu le devis ?", minutesAgo: 30 },
    { chat: "e2e-05d-noe", text: "Oui, merci.", outgoing: true, minutesAgo: 25 },
  ]);
  expect(response.ok()).toBe(true);
  // Le résumé part de zéro : les parcours précédents ont pu avancer le repère.
  await pool.query(`DELETE FROM message_recap_views`);
});

test.afterAll(async () => {
  await pool
    ?.query(
      `DELETE FROM message_accounts WHERE id IN (SELECT t.account_id FROM message_threads t JOIN message_entries e ON e.thread_id = t.id
         WHERE e.sort_key = $1)`,
      [FIRST_SALLE_KEY],
    )
    .catch(() => {});
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const recap = () => page.getByRole("region", { name: "Derniers messages reçus" });
const cardOf = (title: string) =>
  recap()
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: title }) });

test("premier accès : le résumé des 24 dernières heures, une carte par fil, ce qui attend une réponse d'abord", async () => {
  await page.goto("/messages");
  await expect(recap()).toBeVisible();
  await expect(recap().getByText("Premier résumé : il couvre les dernières 24 heures.")).toBeVisible();
  await expect(cardOf(salle)).toHaveCount(1);
  await expect(cardOf(salle)).toContainText("En attente de ta réponse");
  await expect(cardOf(salle)).toContainText("4 nouveaux messages");
  await expect(cardOf(noe)).toContainText("Répondu ensuite");
  const titles = await recap().locator(".recap-card-title").allInnerTexts();
  expect(titles.indexOf(salle)).toBeLessThan(titles.indexOf(noe));
  // Une ligne par conversation : le dernier extrait visible, le reste au clic.
  await expect(
    cardOf(salle)
      .getByRole("list", { name: `Extraits de ${salle}` })
      .getByRole("listitem"),
  ).toHaveCount(1);
  await cardOf(salle)
    .getByRole("button", { name: /Voir l'extrait/ })
    .click();
  await expect(
    cardOf(salle)
      .getByRole("list", { name: `Extraits de ${salle}` })
      .getByRole("listitem"),
  ).toHaveCount(4);
  // Le résumé ne marque rien lu.
  expect(await unreadOfSalle()).toBe(4);
  await expectNoA11yViolations(page);
  await capture("premier");
});

test("le filtre « À répondre » et l'aller-retour avec une conversation gardent le lot, le filtre et l'extrait ouvert", async () => {
  await page.goto("/messages?periode=24h");
  const filters = recap().getByRole("navigation", { name: "Filtrer le résumé" });
  await filters.getByRole("button", { name: "À répondre" }).click();
  await expect(cardOf(noe)).toHaveCount(0);
  await cardOf(salle)
    .getByRole("button", { name: /Voir l'extrait/ })
    .click();
  await cardOf(salle)
    .getByRole("link", { name: /Ouvrir le fil/ })
    .click();
  await expect(page.getByRole("log", { name: `Messages de ${salle}` })).toBeVisible();
  await expect(recap()).toBeHidden();
  await page.getByRole("button", { name: "← Résumé" }).click();
  await expect(recap()).toBeVisible();
  await expect(filters.getByRole("button", { name: "À répondre" })).toHaveAttribute("aria-pressed", "true");
  await expect(cardOf(noe)).toHaveCount(0);
  await expect(
    cardOf(salle)
      .getByRole("list", { name: `Extraits de ${salle}` })
      .getByRole("listitem"),
  ).toHaveCount(4);
});

test("le repère avance après une consultation ; le message suivant fait le résumé suivant ; le marquage s'arrête au lot", async () => {
  await pool.query(`DELETE FROM message_recap_views`);
  await page.goto("/messages");
  await expect(recap()).toBeVisible();
  await expect.poll(async () => (await pool.query(`SELECT count(*)::int AS n FROM message_recap_views`)).rows[0].n).toBe(1);
  await page.reload();
  await expect(cardOf(salle)).toHaveCount(0);
  await expect(recap().getByText(/Rien de neuf/)).toBeVisible();

  // Un nouveau message dans la salle : il fait seul le résumé suivant.
  expect((await relay([{ chat: "e2e-05d-salle", text: "Dernière question : on garde 11 h ?" }])).ok()).toBe(true);
  await page.goto("/messages");
  await expect(cardOf(salle)).toContainText("1 nouveau message");
  // Arrivé après l'ouverture : signalé, jamais ajouté au lot ni marqué lu avec lui.
  expect((await relay([{ chat: "e2e-05d-salle", text: "Message arrivé pendant la lecture." }])).ok()).toBe(true);
  await recap()
    .getByRole("button", { name: /Marquer les 1 messages résumés comme lus/ })
    .click();
  await expect(recap().getByText("Messages du résumé marqués lus.")).toBeVisible();
  await expect.poll(unreadOfSalle).toBe(1);
  await expect(recap().getByRole("status").filter({ hasText: "a reçu du nouveau" })).toBeVisible();
  await expect(cardOf(salle)).toContainText("1 nouveau message");
  await capture("suivant");

  // Le résumé précédent reste consultable.
  await page.reload();
  await expect
    .poll(async () => (await pool.query(`SELECT previous_until FROM message_recap_views`)).rows[0]?.previous_until)
    .not.toBeNull();
  await page.goto("/messages?periode=precedent");
  await expect(recap().getByText("Résumé précédent", { exact: false }).first()).toBeVisible();
  await expectNoA11yViolations(page);
});

test("une ligne par conversation : répondre sur place, « Lu » la retire, une conversation en sourdine n'y entre plus", async () => {
  await relay([{ chat: "e2e-05d-noe", text: "Tu viens samedi ? (ligne e2e-05d)" }]);
  await page.goto("/messages?periode=24h");
  await expect(cardOf(noe)).toContainText("Tu viens samedi ? (ligne e2e-05d)");
  // La flèche ouvre l'éditeur de réponse sous la ligne, sans quitter le résumé ; elle le referme aussi.
  const arrow = cardOf(noe).getByRole("button", { name: `Répondre ici : ${noe}` });
  await arrow.click();
  const reply = cardOf(noe).getByRole("region", { name: /^Répondre : / });
  await expect(reply.getByRole("textbox").first()).toBeFocused();
  await expect(recap()).toBeVisible();
  await expectNoA11yViolations(page);
  await capture("reponse-sur-place");
  await arrow.click();
  await expect(reply).toHaveCount(0);

  // « Lu » : la conversation est marquée lue et sort du résumé, y compris après un rechargement.
  await cardOf(noe).getByRole("button", { name: /^✓ Lu/ }).click();
  await expect(cardOf(noe)).toHaveCount(0);
  await page.goto("/messages?periode=24h");
  await expect(cardOf(noe)).toHaveCount(0);
  // Rien n'est supprimé : « Afficher aussi… » la remontre.
  await recap()
    .getByRole("button", { name: /^Afficher aussi/ })
    .click();
  await expect(cardOf(noe)).toHaveCount(1);

  // En sourdine : un nouveau message n'entre plus dans le résumé ; la conversation reste lisible sous « En sourdine ».
  await pool.query(
    `UPDATE message_threads SET muted_at = now() WHERE kind = 'direct' AND account_id IN
       (SELECT t.account_id FROM message_threads t JOIN message_entries e ON e.thread_id = t.id WHERE e.sort_key = $1)`,
    [FIRST_SALLE_KEY],
  );
  await relay([{ chat: "e2e-05d-noe", text: "Toujours là ? (sourdine e2e-05d)" }]);
  await page.goto("/messages?periode=24h");
  await expect(recap()).toBeVisible();
  await expect(recap().getByText("Toujours là ? (sourdine e2e-05d)")).toHaveCount(0);
  const nav = page.getByRole("navigation", { name: "Vues des messages" });
  await nav.getByRole("link", { name: /^En sourdine/ }).click();
  await expect(
    page.getByRole("region", { name: "Conversations" }).getByRole("button", { name: new RegExp(noe.replace(/[()]/g, "\\$&")) }),
  ).toBeVisible();
  await pool.query(`UPDATE message_threads SET muted_at = NULL`);
});

test("sur téléphone : le résumé d'abord, les conversations à un geste", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/messages?periode=7j");
  await expect(recap()).toBeVisible();
  await page.getByRole("button", { name: "← Conversations" }).click();
  await expect(page.getByRole("region", { name: "Conversations" })).toBeVisible();
  await expect(recap()).toBeHidden();
  await expectNoA11yViolations(page);
  await capture("telephone");
  await page.setViewportSize({ width: 1440, height: 1000 });
});
