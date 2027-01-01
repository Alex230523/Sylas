import { spawn, type ChildProcess } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_FAKE_TRANSLATOR_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 17D : traduire un message, tout un fil, puis une réponse, avec le vrai serveur du traducteur et un
 * moteur inventé. L'original reste à un appui ; rien n'est envoyé, et une panne laisse la conversation lisible.
 */
test.describe.configure({ mode: "serial" });

const lou = "Lou Traduction (e2e-17d)";
const NL = "Hoi Alex, kan je zaterdag om 10u30 aan de sporthal zijn?";
const FR = "Salut Alex, peux-tu être à la salle de sport samedi à 10h30 ?";
const LOSSY = "De training van morgen gaat niet door om 19u, vraag het aan Thomas.";
let page: Page;
let pool: Pool;
let translator: ChildProcess | undefined;
let tokenId = "";
let threadId = "";
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-messages-traduction-${name}.png` })
    : Promise.resolve();

async function startTranslator() {
  const child = spawn(process.execPath, ["deploy/traduction/serveur.mjs"], {
    env: {
      ...process.env,
      PORT: new URL(E2E_FAKE_TRANSLATOR_URL).port,
      HOTE: "127.0.0.1",
      TRADUCTION_MOTEUR: "tests/support/traducteur-fictif.mjs",
    },
  });
  await new Promise<void>((ready, failed) => {
    child.stdout.once("data", () => ready());
    child.once("exit", () => failed(new Error("le traducteur ne démarre pas")));
  });
  translator = child;
}
async function stopTranslator() {
  if (!translator) return;
  const gone = new Promise((done) => translator!.once("exit", done));
  translator.kill();
  await gone;
  translator = undefined;
}

test.beforeAll(async ({ browser }) => {
  await startTranslator();
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  const created = await createCaptureToken(pool, { label: "Relève (e2e-17d)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  const now = Date.now();
  const response = await page.request.post("/api/capture/messages", {
    headers: { Authorization: `Bearer ${created.token}` },
    data: {
      version: 2,
      platform: "WhatsApp",
      account: "compte-e2e-17d",
      chats: [{ id: "e2e-17d-lou", type: "single", title: lou }],
      items: [NL, "On se voit demain ?", LOSSY, "Sebiet!"].map((text, i) => ({
        chat: "e2e-17d-lou",
        id: `t${i}`,
        outgoing: false,
        sender: lou,
        timestamp: new Date(now - (10 - i) * 60_000).toISOString(),
        sortKey: String(71700001 + i),
        text,
      })),
    },
  });
  expect(response.ok()).toBe(true);
  threadId = (
    await pool.query<{ thread_id: string }>("SELECT thread_id FROM message_entries WHERE sort_key = $1", ["71700001".padStart(40, "0")])
  ).rows[0]!.thread_id;
});

test.afterAll(async () => {
  await stopTranslator();
  await pool?.query("DELETE FROM message_drafts WHERE thread_id = $1", [threadId]).catch(() => {});
  await pool
    ?.query("DELETE FROM message_accounts WHERE id IN (SELECT account_id FROM message_threads WHERE id = $1)", [threadId])
    .catch(() => {});
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const log = () => page.getByRole("log", { name: `Messages de ${lou}` });
const row = (text: string) => log().locator(".msg-row").filter({ hasText: text });
const whole = () => page.getByRole("button", { name: "Traduire ce fil" });

test("un message : sa traduction, sa langue, l'original à un appui ; une langue inconnue se choisit", async () => {
  await page.goto(`/messages?fil=${threadId}`);
  await expect(row(NL)).toBeVisible();
  // Une langue étrangère reconnue se traduit d'un appui sous la bulle ; une langue incertaine passe par les actions.
  await expect(row("Sebiet!").getByRole("button", { name: /^Traduire/ })).toHaveCount(0);
  await row(NL).getByRole("button", { name: "Traduire ce message du néerlandais" }).click();
  await expect(row(FR)).toContainText("Traduit du néerlandais");
  await expect(log().getByText(NL)).toHaveCount(0);
  await row(FR).getByRole("button", { name: "Voir l'original" }).click();
  await expect(row(NL).locator('[lang="nl"]')).toHaveText(NL);
  await row(NL).getByRole("button", { name: "Voir la traduction" }).click();
  await expect(row(FR)).toBeVisible();

  await row("Sebiet!")
    .getByRole("button", { name: /^Actions du message/ })
    .click();
  await page.getByRole("dialog", { name: "Actions du message" }).getByRole("button", { name: "Traduire", exact: true }).click();
  await expect(row("Sebiet!")).toContainText("Langue non reconnue");
  await row("Sebiet!").getByRole("button", { name: "néerlandais" }).click();
  await expect(row("À tout de suite !")).toBeVisible();
});

test("tout le fil : le choix se garde, le français reste, ce qui manque est dit", async () => {
  // « Traduire ce fil » est rangé derrière « Plus d'actions » : on l'ouvre pour lire son état, puis pour le changer.
  const more = page.getByRole("button", { name: "Plus d'actions" });
  await more.click();
  await expect(whole()).toHaveAttribute("aria-pressed", "false");
  await whole().click();
  await more.click();
  await expect(whole()).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(row(FR)).toBeVisible();
  await expect(row("L'entraînement de demain est annulé.")).toContainText("À vérifier dans l'original : 19, Thomas");
  // Ni le français, ni ce qui n'est pas reconnu : aucun mot de plus dans ces bulles.
  await expect(row("On se voit demain ?")).not.toContainText("Traduit");
  await expect(row("Sebiet!")).not.toContainText("Langue");
  // La liste garde le message d'origine : une traduction ne sort pas de la conversation ouverte.
  await expect(page.getByText(FR)).toHaveCount(1);
  await expectNoA11yViolations(page);
  await capture("fil");
});

test("une réponse : les deux versions et le retour en français, puis Alex choisit ; rien n'est envoyé", async () => {
  const composer = page.getByRole("region", { name: /^Répondre : / });
  const field = composer.getByRole("textbox", { name: `Message à ${lou} · WhatsApp` });
  await field.fill("Oui, je serai là samedi.");
  await composer.getByRole("button", { name: "Traduire", exact: true }).click();
  const panel = composer.getByRole("region", { name: "Traduire la réponse" });
  await panel.getByRole("button", { name: "Leur langue" }).click();
  await expect(panel.getByRole("button", { name: "En néerlandais" })).toHaveAttribute("aria-pressed", "true");
  await expect(panel.locator("dd")).toHaveText(["Oui, je serai là samedi.", "Ja, ik ben er zaterdag.", "Oui, je serai là samedi."]);
  await expect(field).toHaveValue("Oui, je serai là samedi.");
  await expectNoA11yViolations(page);
  await capture("reponse");
  await panel.getByRole("button", { name: "Mettre cette version dans la réponse" }).click();
  await expect(field).toHaveValue("Ja, ik ben er zaterdag.");
  await composer.getByRole("button", { name: "Revenir à mon texte" }).click();
  await expect(field).toHaveValue("Oui, je serai là samedi.");
  expect((await pool.query("SELECT 1 FROM message_sends WHERE thread_id = $1", [threadId])).rowCount).toBe(0);
});

test("sur téléphone, puis traducteur arrêté : la conversation reste lisible, et reprend", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(row(FR)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await row(FR).scrollIntoViewIfNeeded();
  await capture("telephone");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await stopTranslator();
  await page.reload();
  const alert = page.getByRole("alert").filter({ hasText: "Le traducteur local ne répond pas" });
  await expect(alert).toBeVisible();
  await expect(row(NL)).toBeVisible();
  await startTranslator();
  await alert.getByRole("button", { name: "Réessayer" }).click();
  await expect(row(FR)).toBeVisible();
});

test("Réglages : le traducteur s'essaie sur une phrase inventée", async () => {
  await page.goto("/reglages/messages");
  await page.getByRole("button", { name: "Essayer le traducteur" }).click();
  await expect(page.getByRole("status").filter({ hasText: "De training begint zaterdag" })).toContainText("donne «");
  await expectNoA11yViolations(page);
});
