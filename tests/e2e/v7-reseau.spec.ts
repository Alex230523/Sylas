import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { addLink, addPersonRole, declareAffiliation } from "../../src/domains/crm/identities";
import { createPerson } from "../../src/domains/crm/people";
import { addSkill } from "../../src/domains/crm/skills";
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
  await pool?.query(`DELETE FROM crm_lists WHERE name LIKE '%e2e16'`).catch(() => {});
  await pool?.query(`DELETE FROM items WHERE id = ANY($1)`, [Object.values(ids)]).catch(() => {});
  await pool?.query(`DELETE FROM items WHERE kind = 'organization' AND title = 'Atelier e2e16f'`).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("Mon réseau : couronnes, « Pourquoi ici ? », proximité choisie puis annulée, importance d'un groupe", async () => {
  await page.goto("/contacts/reseau");
  await expect(page.getByRole("heading", { name: "Ma carte", level: 1 })).toBeVisible();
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
const volet = () => page.getByRole("complementary", { name: "À côté de la carte" });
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
  // Depuis « Ma carte », la fiche d'une bulle ne flotte plus sur la carte : elle se pose dans le volet, à côté.
  await expect(volet().getByRole("region", { name: "Fiche compacte : Iris Réseau e2e09" })).toBeInViewport();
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
  await expect(page.getByRole("heading", { name: "Ma carte", level: 1 })).toBeVisible();
  await expect(question).toHaveCount(0);
});

test("tes groupes : créer, remplir, zone et filtre, groupe principal, renommer, retirer de la carte, supprimer", async () => {
  await page.goto("/contacts/reseau");
  const panel = page.getByRole("region", { name: /^Tes groupes/ });
  const create = panel.getByRole("form", { name: "Nouveau groupe" });
  await create.getByRole("textbox").fill("Amis proches");
  await create.getByRole("button", { name: "Créer le groupe" }).click();
  await expect(panel.getByRole("alert")).toContainText("existe déjà");
  await create.getByRole("textbox").fill("Camp e2e16");
  await create.getByRole("button", { name: "Créer le groupe" }).click();
  const add = panel.getByRole("form", { name: "Ajouter à Camp e2e16" });
  for (const name of ["Jade", "Noé"]) {
    await add.getByRole("textbox").fill(`${name} Réseau`);
    await add.getByRole("button", { name: `Choisir ${name} Réseau e2e09` }).click();
    await add.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(panel.getByRole("list", { name: "Membres de Camp e2e16" })).toContainText(`${name} Réseau e2e09`);
  }
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await panel.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-groupes.png` });

  // Jade est une amie proche : elle garde sa zone, jusqu'à ce que son groupe principal soit choisi.
  await carte()
    .getByRole("button", { name: /^Jade Réseau e2e09/ })
    .click();
  const card = page.getByRole("region", { name: "Fiche compacte : Jade Réseau e2e09" });
  await expect(card).toContainText("Groupes : Amis proches, Camp e2e16");
  await card.getByText("Ses groupes").click();
  await card.getByLabel("Groupe principal").selectOption({ label: "Camp e2e16" });
  await expect(card).toContainText("Groupes : Camp e2e16, Amis proches");
  await expect(page.getByRole("status").filter({ hasText: "placée avec « Camp e2e16 »" })).toBeVisible();
  await expect(carte()).toContainText("Camp e2e16");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) {
    await carte().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-groupe-carte.png` });
  }
  // Sortir du groupe depuis la bulle, puis annuler.
  const members = async () =>
    (await pool.query(`SELECT count(*)::int AS n FROM crm_list_members m JOIN crm_lists l ON l.id = m.list_id WHERE l.name = 'Camp e2e16'`))
      .rows[0].n;
  await card.getByLabel("Camp e2e16", { exact: true }).click();
  await expect.poll(members).toBe(1);
  await page.getByRole("status").getByRole("button", { name: "Annuler" }).first().click();
  await expect.poll(members).toBe(2);
  await page.keyboard.press("Escape");
  await page.getByLabel("Cercle ou groupe").selectOption({ label: "Camp e2e16" });

  // Téléphone, thème sombre.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await panel.scrollIntoViewIfNeeded();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await panel.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-groupes-telephone.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 1000 });

  const rename = panel.getByRole("form", { name: "Renommer Camp e2e16" });
  await rename.getByRole("textbox").fill("Anciens e2e16");
  await rename.getByRole("button", { name: "Renommer" }).click();
  await panel.getByRole("button", { name: "Retirer de la carte" }).click();
  await expect(page.getByLabel("Cercle ou groupe").getByRole("option", { name: "Anciens e2e16" })).toHaveCount(0);
  // Le filtre du groupe retiré ne laisse pas la carte grisée.
  await expect(page.getByLabel("Cercle ou groupe")).toHaveValue("");
  const existing = panel.getByRole("form", { name: "Montrer une liste de l'annuaire" });
  await existing.getByRole("combobox").selectOption({ label: "Anciens e2e16 (2 personnes)" });
  await existing.getByRole("button", { name: "Montrer sur la carte" }).click();
  await expect(panel.getByRole("list", { name: "Tes groupes" })).toContainText("Anciens e2e16");
  await panel.getByRole("button", { name: "Supprimer", exact: true }).click();
  await panel.getByRole("button", { name: "Oui, supprimer" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "Aucune fiche n'a changé." })).toBeVisible();
  expect((await pool.query(`SELECT 1 FROM crm_lists WHERE name LIKE '%e2e16'`)).rowCount).toBe(0);
  await expect(carte().getByRole("button", { name: /^Jade Réseau e2e09/ })).toBeVisible();
});

test("organisation et dernier contact : filtrer, voir qui est hors de la carte, montrer puis retirer une organisation", async () => {
  await declareAffiliation(pool, { personId: ids.jade!, organization: "Atelier e2e16f" }, "owner");
  // Sans rôle ni échange, Zoé reste « À préciser », hors de la carte.
  ids.zoe = (await createPerson(pool, { givenName: "Zoé", familyName: "Réseau e2e16f", inICloud: false }, "owner")).id;
  await declareAffiliation(pool, { personId: ids.zoe, organization: "Atelier e2e16f" }, "owner");
  await page.goto("/contacts/reseau");
  const filters = page.getByRole("search", { name: "Filtres du réseau" });
  await filters.getByLabel("Organisation").selectOption({ label: "Atelier e2e16f" });
  const count = page.getByRole("status").filter({ hasText: "sur la carte" });
  await expect(count).toHaveText("1 personne sur la carte, 1 hors de la carte.");
  await page.getByText("Voir qui est hors de la carte").click();
  await expect(page.getByRole("list", { name: "Correspondent hors de la carte" })).toHaveText("Zoé Réseau e2e16f");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-filtres.png` });
  await filters.getByLabel("Dernier contact").selectOption({ label: "Depuis un mois" });
  await expect(count).toHaveText("0 personne sur la carte.");
  await filters.getByLabel("Dernier contact").selectOption({ label: "Aucun connu" });
  await expect(count).toHaveText("1 personne sur la carte, 1 hors de la carte.");
  await page.getByRole("button", { name: "Effacer les filtres" }).click();
  await expect(count).toHaveCount(0);
  await expect(filters.getByLabel("Organisation")).toHaveValue("");

  const block = page.getByRole("region", { name: /^Organisations sur la carte/ });
  await block.getByLabel("Organisation à montrer").selectOption({ label: "Atelier e2e16f (2 personnes)" });
  await block.getByRole("button", { name: "Montrer l'organisation" }).click();
  const shown = block.getByRole("list", { name: "Organisations sur la carte" });
  await expect(shown).toContainText("Atelier e2e16f · 2 personnes, dont 1 sur la carte");
  await expect(filters.getByLabel("Cercle ou groupe").getByRole("option", { name: "Atelier e2e16f" })).toHaveCount(1);

  // Téléphone, thème sombre.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.SYLAS_E2E_CAPTURES) {
    await block.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-organisations-telephone.png` });
    await filters.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-filtres-telephone.png` });
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await shown.getByRole("button", { name: "Retirer Atelier e2e16f" }).click();
  await expect(block.getByRole("status")).toContainText("n'est plus sur la carte");
  await block.getByRole("status").getByRole("button", { name: "Annuler" }).click();
  await expect(shown).toContainText("Atelier e2e16f");
  await shown.getByRole("button", { name: "Retirer Atelier e2e16f" }).click();
  await expect(shown).toHaveCount(0);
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
  // Le nom du cercle, jamais sa clé.
  await expect(card).toContainText("Groupes : Amis proches");
  await card.getByRole("button", { name: "Montrer ses relations" }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 relation de Jade Réseau e2e09 ajoutée" })).toBeVisible();
  await expect(map.getByRole("button", { name: /^Noé Réseau e2e09/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-reseau-fiche.png`, fullPage: true });
});

test("Ma carte : à recontacter, couleur par dernier échange, rappel réglé depuis une bulle, onglet Lieux", async () => {
  // Iris : des nouvelles voulues tous les 30 jours, le dernier appel date de 100 jours.
  await pool.query(`UPDATE crm_people SET keep_in_touch_days = 30 WHERE item_id = $1`, [ids.iris]);
  await pool.query(
    `INSERT INTO crm_person_reminders (person_id, activated_on) VALUES ($1, current_date - 120)
     ON CONFLICT (person_id) DO UPDATE SET activated_on = EXCLUDED.activated_on, snoozed_until = NULL, paused_on = NULL`,
    [ids.iris],
  );
  await pool.query(
    `INSERT INTO crm_interactions (person_item_id, occurred_at, kind, note) VALUES ($1, now() - interval '100 days', 'call', 'Appel fictif')`,
    [ids.iris],
  );
  await page.goto("/contacts/reseau");
  await expect(page.getByRole("heading", { name: "Ma carte", level: 1 })).toBeVisible();
  const due = volet().getByRole("list", { name: "Personnes à recontacter" }).getByRole("listitem").filter({ hasText: "Iris Réseau e2e09" });
  await expect(due).toContainText("Tu voulais des nouvelles tous les 30 jours.");
  await expect(due.getByRole("link", { name: "Préparer un message pour Iris Réseau e2e09" })).toHaveAttribute(
    "href",
    `/contacts/${ids.iris}?onglet=relation#message`,
  );
  const iris = carte().getByRole("button", { name: /^Iris Réseau e2e09, .*à recontacter$/ });
  await expect(iris).toBeVisible();

  // La couleur se choisit au-dessus de la carte ; Iris passe dans « Un à six mois ».
  const colors = page.getByRole("group", { name: "Colorer par" });
  await expect(colors.getByRole("button", { name: "Cercle" })).toHaveAttribute("aria-pressed", "true");
  await colors.getByRole("button", { name: "Dernier échange" }).click();
  await expect(iris.locator("circle").last()).toHaveAttribute("fill", "#f47230");
  await page.getByText("Légende").click();
  await expect(page.getByRole("listitem").filter({ hasText: "Aucun échange connu" })).toBeVisible();
  await page.getByText("Légende").click();

  // Une bulle choisie : sa fiche remplace le volet, et son rappel se règle là, avec une durée à elle.
  await carte()
    .getByRole("button", { name: /^Jade Réseau e2e09/ })
    .click();
  const card = volet().getByRole("region", { name: "Fiche compacte : Jade Réseau e2e09" });
  await expect(card).toContainText("Rappel : aucun.");
  await expect(volet().getByRole("list", { name: "Personnes à recontacter" })).toBeHidden();
  const reminder = card.getByRole("form", { name: "Rappel pour Jade Réseau e2e09" });
  await reminder.getByLabel("Me prévenir sans nouvelles").selectOption({ label: "Autre durée…" });
  await reminder.getByLabel("Nombre de jours").fill("45");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/ma-carte-liens.png` });
  await reminder.getByRole("button", { name: "Activer le rappel pour Jade Réseau e2e09" }).click();
  await expect
    .poll(
      async () => (await pool.query(`SELECT keep_in_touch_days FROM crm_people WHERE item_id = $1`, [ids.jade])).rows[0].keep_in_touch_days,
    )
    .toBe(45);
  await expect(card).toContainText("Rappel : tous les 45 jours, à jour");
  await card.getByRole("button", { name: "Fermer" }).click();
  await expect(volet().getByRole("list", { name: "Personnes à recontacter" })).toBeVisible();
  await page.emulateMedia({ colorScheme: "dark" });
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/ma-carte-liens-nuit.png` });
  await page.emulateMedia({ colorScheme: "light" });

  // Les deux vues de la même carte.
  const views = page.getByRole("navigation", { name: "Vue de la carte" });
  await expect(views.getByRole("link", { name: "Liens" })).toHaveAttribute("aria-current", "page");
  await views.getByRole("link", { name: "Lieux" }).click();
  await expect(page).toHaveURL(/\/contacts\/carte$/);
  await expect(page.getByRole("heading", { name: "Ma carte", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Vue de la carte" }).getByRole("link", { name: "Lieux" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("Demander à la carte : un silence, une compétence, un chemin ; la carte allume qui répond", async () => {
  await addSkill(pool, { personId: ids.jade!, label: "Comptabilité" }, "owner");
  await page.goto("/contacts/reseau");
  const ask = page.getByRole("region", { name: "Demander à la carte" });
  const bubble = (name: RegExp) => carte().getByRole("button", { name });
  // Iris : dernier appel il y a 100 jours. Jade : aucun échange connu, donc ni allumée ni comptée comme un silence.
  await ask.getByRole("textbox", { name: "Demander à la carte" }).fill("Sans nouvelles depuis 3 mois");
  await ask.getByRole("button", { name: "Demander", exact: true }).click();
  const answer = ask.getByRole("status");
  await expect(answer).toContainText("Sans échange connu depuis 3 mois");
  await expect(answer).toContainText("sans aucun échange connu");
  await expect(bubble(/^Iris Réseau e2e09/)).toHaveAttribute("opacity", "1");
  await expect(bubble(/^Jade Réseau e2e09/)).toHaveAttribute("opacity", "0.22");
  await answer.getByRole("button", { name: "Effacer la réponse de la carte" }).click();
  await expect(bubble(/^Jade Réseau e2e09/)).toHaveAttribute("opacity", "1");

  await ask.getByRole("button", { name: "Qui peut m'aider en comptabilité ?" }).click();
  await expect(answer).toContainText("Compétence : comptabilité : 1 personne.");
  await expect(answer.getByRole("list", { name: "Pourquoi ces personnes" })).toContainText("Compétence notée : Comptabilité");
  await expect(answer).toContainText("Disponibilité inconnue");
  await expect(bubble(/^Jade Réseau e2e09/)).toHaveAttribute("opacity", "1");
  await expect(bubble(/^Iris Réseau e2e09/)).toHaveAttribute("opacity", "0.22");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/ma-carte-demander.png` });

  await ask.getByRole("textbox", { name: "Demander à la carte" }).fill("Comment joindre Noé Réseau e2e09 ?");
  await ask.getByRole("textbox", { name: "Demander à la carte" }).press("Enter");
  await expect(answer).toContainText("Chemin vers Noé Réseau e2e09");
  await expect(answer.getByRole("list", { name: "Chemins connus" }).getByRole("listitem").first()).toContainText(
    /^Toi → .*Noé Réseau e2e09/,
  );
  await ask.getByRole("textbox", { name: "Demander à la carte" }).fill("Personne Inconnue e2e");
  await ask.getByRole("button", { name: "Demander", exact: true }).click();
  await expect(answer).toContainText("Nom contenant « Personne Inconnue e2e » : personne.");
});
