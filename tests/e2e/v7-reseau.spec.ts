import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { addLink, addPersonRole } from "../../src/domains/crm/identities";
import { createPerson } from "../../src/domains/crm/people";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 09B (C10) : « Mon réseau » (couronnes, fenêtre ancrée au nœud, « Pourquoi ici ? »,
 * proximité choisie avec confirmation et Annuler, importance des groupes) et la vue Relationnelle d'une fiche
 * (centrée sur la personne, toi identifiable, « Revenir à moi », degré suivant sur demande). Données fictives.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const ids: Record<string, string> = {};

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
  for (const [key, given] of [
    ["iris", "Iris"],
    ["jade", "Jade"],
    ["noe", "Noé"],
  ] as const)
    ids[key] = (await createPerson(pool, { givenName: given, familyName: "Réseau e2e09", inICloud: false }, "owner")).id;
  await addPersonRole(pool, { personId: ids.iris!, typeId: "partenaire-vie" }, "owner");
  await addPersonRole(pool, { personId: ids.jade!, typeId: "ami-proche" }, "owner");
  await addLink(pool, { from: { personId: ids.iris! }, to: { personId: ids.jade! }, typeId: "parent" }, "owner");
  await addLink(pool, { from: { personId: ids.jade! }, to: { personId: ids.noe! }, typeId: "ami" }, "owner");
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM crm_network_groups WHERE group_key = 'couple'`).catch(() => {});
  await pool?.query(`DELETE FROM items WHERE id = ANY($1)`, [Object.values(ids)]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("Mon réseau : couronnes, « Pourquoi ici ? », proximité choisie puis annulée, importance d'un groupe", async () => {
  await page.goto("/contacts/reseau");
  await expect(page.getByRole("heading", { name: "Mon réseau", level: 1 })).toBeVisible();
  const map = page.getByRole("group", { name: "Carte de ton réseau" });
  const iris = map.getByRole("button", { name: "Iris Réseau e2e09, Cercle intime" });
  await expect(iris).toBeVisible();
  await expect(map.getByRole("img", { name: /Iris Réseau e2e09 est parent de Jade Réseau e2e09/ })).toHaveCount(1);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau.png`, fullPage: true });

  await iris.click();
  const card = page.getByRole("region", { name: "Fiche compacte : Iris Réseau e2e09" });
  await expect(card).toContainText("Cercle intime · suggestion");
  await card.getByText("Pourquoi ici ?").click();
  await expect(card).toContainText("Type déclaré : Partenaire");
  await card.getByLabel("Modifier la proximité").selectOption("4");
  await expect(card).toContainText("Passera dans « Connaissance »");
  await card.getByRole("button", { name: "Confirmer" }).click();
  const status = page.getByRole("status").filter({ hasText: "placée dans « Connaissance »" });
  await expect(status).toBeVisible();
  await expect
    .poll(
      async () => (await pool.query(`SELECT manual_level FROM crm_network_people WHERE person_id = $1`, [ids.iris])).rows[0]?.manual_level,
    )
    .toBe(4);
  await status.getByRole("button", { name: "Annuler" }).click();
  await expect
    .poll(
      async () => (await pool.query(`SELECT manual_level FROM crm_network_people WHERE person_id = $1`, [ids.iris])).rows[0]?.manual_level,
    )
    .toBeNull();

  await page.getByLabel("Importance personnelle : Couple").selectOption("majeur");
  await expect
    .poll(
      async () =>
        (await pool.query(`SELECT importance FROM crm_network_groups WHERE group_key = 'couple' AND dimension = 'personnelle'`)).rows[0]
          ?.importance,
    )
    .toBe("majeur");
  await expect(page.getByRole("region", { name: /Le réseau en liste/ })).toContainText("Iris Réseau e2e09");
});

const stored = async (id: string) =>
  (
    await pool.query<{ manual_level: number | null; map_x: number | null; map_y: number | null }>(
      `SELECT manual_level, map_x, map_y FROM crm_network_people WHERE person_id = $1`,
      [id],
    )
  ).rows[0] ?? { manual_level: null, map_x: null, map_y: null };
const carte = () => page.getByRole("group", { name: "Carte de ton réseau" });
const mode = (name: string) => page.getByRole("group", { name: "Mode de la carte" }).getByRole("button", { name, exact: true });
const centreOf = async (name: RegExp) => {
  const b = (await carte().getByRole("button", { name }).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** Glisser une bulle jusqu'à une distance du centre, en unités de la carte, sans la lâcher. */
const drag = async (name: RegExp, distance: number) => {
  await carte().scrollIntoViewIfNeeded();
  const [from, me, box] = [await centreOf(name), await centreOf(/^Toi/), (await carte().boundingBox())!];
  const unit = Math.min(box.width, box.height) / 1000;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(me.x + 40, me.y + distance * unit * 0.6, { steps: 4 });
  await page.mouse.move(me.x, me.y + distance * unit, { steps: 4 });
};

test("Organiser : glisser, flèches, figer, remettre en place ; la proximité ne bouge pas", async () => {
  await page.goto("/contacts/reseau");
  const iris = /^Iris Réseau e2e09, Cercle intime/;
  // En mode Explorer, glisser ne fait rien.
  await drag(iris, 300);
  await page.mouse.up();
  expect((await stored(ids.iris!)).map_x).toBeNull();
  await page.keyboard.press("Escape");
  await mode("Organiser").click();
  await drag(iris, 300);
  await page.mouse.up();
  await expect(page.getByRole("status").filter({ hasText: "Iris Réseau e2e09 : déplacée à l'écran." })).toBeVisible();
  const moved = await stored(ids.iris!);
  expect(moved.manual_level).toBeNull();
  expect(Math.abs(moved.map_y! - 300)).toBeLessThan(6);
  // Un glisser n'ouvre pas la fenêtre de la bulle ; les flèches la déplacent aussi.
  await expect(page.getByRole("region", { name: /^Fiche compacte/ })).toHaveCount(0);
  await carte().getByRole("button", { name: iris }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => Math.round((await stored(ids.iris!)).map_x! - moved.map_x!)).toBe(24);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("group", { name: "Déplacer Iris Réseau e2e09" })).toBeVisible();
  // La fenêtre d'une bulle posée tout en bas reste entière dans la carte.
  const [card, area] = [
    (await page.getByRole("region", { name: "Fiche compacte : Iris Réseau e2e09" }).boundingBox())!,
    (await carte().boundingBox())!,
  ];
  expect(card.y + card.height).toBeLessThanOrEqual(area.y + area.height + 1);
  expect(card.y).toBeGreaterThanOrEqual(area.y - 1);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-organiser.png` });
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(carte().getByRole("button", { name: /^Iris Réseau e2e09, Cercle intime, place choisie à l'écran/ })).toBeVisible();
  await mode("Organiser").click();
  await page.getByRole("button", { name: "Figer la disposition" }).click();
  await expect.poll(async () => (await stored(ids.jade!)).map_x).not.toBeNull();
  await page.getByRole("button", { name: "Tout remettre en place" }).click();
  await expect.poll(async () => (await stored(ids.iris!)).map_x).toBeNull();
  await page.getByRole("status").getByRole("button", { name: "Annuler" }).click();
  await expect.poll(async () => (await stored(ids.iris!)).map_x).not.toBeNull();
  await page.getByRole("button", { name: "Tout remettre en place" }).click();
  await expect.poll(async () => (await stored(ids.jade!)).map_x).toBeNull();
});

test("Modifier la proximité : couronne visée, rien avant la confirmation, annuler ; quelqu'un hors de la carte", async () => {
  await page.goto("/contacts/reseau");
  await mode("Modifier la proximité").click();
  const iris = /^Iris Réseau e2e09/;
  await drag(iris, 270);
  await expect(carte().locator("[data-target]")).toHaveText("Relation régulière");
  await page.mouse.up();
  const confirm = page.getByRole("form", { name: "Confirmer la proximité de Iris Réseau e2e09" });
  await expect(confirm).toContainText("Placer Iris Réseau e2e09 dans « Relation régulière » ?");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-proximite.png` });
  expect((await stored(ids.iris!)).manual_level).toBeNull();
  await confirm.getByRole("button", { name: "Annuler" }).click();
  await expect(confirm).toHaveCount(0);
  expect((await stored(ids.iris!)).manual_level).toBeNull();
  await drag(iris, 270);
  await page.mouse.up();
  await confirm.getByRole("button", { name: "Confirmer" }).click();
  await expect.poll(async () => (await stored(ids.iris!)).manual_level).toBe(3);
  await expect(carte().getByRole("button", { name: "Iris Réseau e2e09, Relation régulière", exact: true })).toBeVisible();
  await page.getByRole("status").getByRole("button", { name: "Annuler" }).click();
  await expect.poll(async () => (await stored(ids.iris!)).manual_level).toBeNull();

  const form = page.getByRole("form", { name: "Placer une personne par son nom" });
  await form.getByRole("textbox").fill("Noé Réseau");
  await form.getByRole("button", { name: /^Choisir Noé Réseau e2e09/ }).click();
  await form.getByRole("combobox", { name: "Couronne" }).selectOption({ label: "Connaissance" });
  await form.getByRole("button", { name: "Placer", exact: true }).click();
  await expect(carte().getByRole("button", { name: "Noé Réseau e2e09, Connaissance", exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByRole("group", { name: "Mode de la carte" }).scrollIntoViewIfNeeded();
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-telephone.png` });
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 1000 });
});

test("une question concrète : « oui » fixe la couronne, s'annule, et ne revient pas", async () => {
  await addPersonRole(pool, { personId: ids.noe!, typeId: "ami-proche" }, "owner");
  await pool.query(`UPDATE crm_network_people SET manual_level = NULL WHERE person_id = $1`, [ids.noe]);
  await pool.query(
    `INSERT INTO crm_interactions (person_item_id, occurred_at, kind, note) VALUES ($1, now() - interval '200 days', 'call', 'Appel fictif')`,
    [ids.noe],
  );
  await page.goto("/contacts/reseau");
  const panel = page.getByRole("region", { name: "Une question sur ton réseau" });
  const question = panel.getByRole("listitem").filter({ hasText: "Garder Noé Réseau e2e09 dans « Très proche »" });
  await expect(question).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-question.png` });
  await question.getByRole("button", { name: /^Oui/ }).click();
  await expect.poll(async () => (await stored(ids.noe!)).manual_level).toBe(2);
  await panel.getByRole("button", { name: "Annuler" }).click();
  await expect.poll(async () => (await stored(ids.noe!)).manual_level).toBeNull();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Mon réseau", level: 1 })).toBeVisible();
  await expect(question).toHaveCount(0);
});

test("vue Relationnelle : centrée sur la fiche, toi identifiable, degré suivant sur demande", async () => {
  await page.goto(`/contacts/${ids.iris}?fiche=relationnelle`);
  const panel = page.getByRole("region", { name: /Carte des relations/ });
  await expect(panel.getByRole("link", { name: "Revenir à moi" })).toHaveAttribute("href", "/contacts/reseau");
  const map = panel.getByRole("group", { name: "Carte des relations de la fiche" });
  await expect(map.getByRole("button", { name: "Toi" })).toBeVisible();
  await expect(map.getByRole("img", { name: /Pour toi : Partenaire/ })).toHaveCount(1);
  await map.getByRole("button", { name: /^Jade Réseau e2e09/ }).click();
  const card = page.getByRole("region", { name: "Fiche compacte : Jade Réseau e2e09" });
  await card.getByRole("button", { name: "Montrer ses relations" }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 relation de Jade Réseau e2e09 ajoutée" })).toBeVisible();
  await expect(map.getByRole("button", { name: /^Noé Réseau e2e09/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-fiche.png`, fullPage: true });
});
