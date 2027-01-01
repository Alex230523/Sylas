import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { localDate } from "../../src/lib/time";
import { createItem } from "../../src/lib/items/items";
import { createPerson } from "../../src/domains/crm/people";
import { recordEncounter } from "../../src/domains/crm/encounters";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 08A : la recherche universelle (12.3) et « Poser la question » de l'annuaire (C3). Une
 * question devient des filtres visibles qu'on retire ou change ; la réponse renvoie à l'élément exact ; un montant
 * incertain est montré à part. Données fictives, aucune IA.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const created: string[] = [];
let person = "";
const tag = "e2e08";

async function mail(subject: string, body: string, daysAgo: number, type?: string) {
  const item = await createItem(
    pool,
    { kind: "mail", title: subject, source: `gmail-${tag}`, externalId: `${tag}-${created.length}` },
    "owner",
  );
  created.push(item.id);
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, to_addresses, subject, snippet, body_text, received_at, is_read)
     VALUES ($1, $2, $3, $3, 'inbox', 'Fournisseur Fictif', 'fournisseur@example.test', '[]', $4, '', $5, now() - make_interval(days => $6), true)`,
    [item.id, `gmail-${tag}`, `${tag}-p-${created.length}`, subject, body, daysAgo],
  );
  if (type)
    await pool.query(
      `INSERT INTO mail_triage (item_id, status, type, urgency, method, summary) VALUES ($1, 'done', $2, 1, 'rules', 'Résumé')`,
      [item.id, type],
    );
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
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'gmail', 'Gmail e2e-08', true, '{}') ON CONFLICT (id) DO NOTHING`,
    [`gmail-${tag}`],
  );
  await mail("Chargeurs trottinettes (e2e08)", "Les chargeurs zorglub des trottinettes arrivent.", 30);
  await mail("Re: chargeurs trottinettes (e2e08)", "Finalement les chargeurs zorglub sont livrés jeudi.", 2);
  await mail("Facture zorglub salle (e2e08)", "Montant à payer : 650,00 €", 1, "facture");
  await mail("Facture zorglub mystère (e2e08)", "Votre facture est dans votre espace client.", 1, "facture");
  const lou = await createPerson(pool, { givenName: "Lou", familyName: "Croisée e2e08", inICloud: false }, "owner");
  person = lou.id;
  // Le 12 du mois d'avant, compté depuis la date de Bruxelles : entre 23 h et minuit UTC le dernier jour du
  // mois, Bruxelles est déjà au mois suivant.
  const [y, m] = localDate().split("-").map(Number);
  const lastMonth = new Date(Date.UTC(y!, m! - 2, 12, 12));
  await recordEncounter(pool, { personIds: [lou.id], occurredAt: lastMonth.toISOString(), place: "Zorgville, salle e2e08" }, "owner");
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM items WHERE id = ANY($1)`, [[...created, person]]).catch(() => {});
  await pool?.query(`DELETE FROM crm_encounters WHERE place = 'Zorgville, salle e2e08'`).catch(() => {});
  await pool?.query(`DELETE FROM connectors WHERE id = $1`, [`gmail-${tag}`]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("une question devient des filtres ; la réponse renvoie au mail exact ; un montant incertain est à part", async () => {
  await page.goto(`/recherche?q=${encodeURIComponent("Retrouve le dernier mail concernant les chargeurs zorglub")}`);
  await expect(page.getByRole("heading", { name: "Rechercher", level: 1 })).toBeVisible();
  const chips = page.getByRole("list", { name: "Filtres compris" });
  await expect(chips).toContainText("Dans : Mails");
  await expect(chips).toContainText("Le plus récent");
  await expect(page.getByRole("status").filter({ hasText: /^Le plus récent/ })).toHaveText(
    /^Le plus récent : « Re: chargeurs trottinettes \(e2e08\) »/,
  );
  const mails = page.getByRole("region", { name: /^Mails/ });
  await expect(mails.getByRole("link", { name: "Re: chargeurs trottinettes (e2e08)" })).toHaveAttribute("href", /^\/mails\//);
  await expect(mails).toContainText("livrés jeudi");
  await expectNoA11yViolations(page);

  // Retirer « Le plus récent » : les deux mails ; décocher Mails est refusé tant que c'est la seule source.
  await chips.getByRole("button", { name: "Retirer le filtre : Le plus récent" }).click();
  await expect(mails.getByRole("link")).toHaveCount(2);

  const field = page.getByLabel("Rechercher ou poser une question");
  // « Les 7 derniers jours », pas « ce mois-ci » : le 1er du mois, la facture d'hier est du mois d'avant.
  await field.fill("Factures zorglub sur les 7 derniers jours au-dessus de 500 €");
  await page.getByRole("button", { name: "Poser la question" }).click();
  await expect(page).toHaveURL(/\/recherche\?q=Factures/);
  await expect(chips).toContainText("Montant au-dessus de 500 €");
  await expect(mails.getByRole("link", { name: "Facture zorglub salle (e2e08)" })).toBeVisible();
  await expect(mails).toContainText("Montant à payer : 650 €");
  const unsure = mails.getByRole("heading", { name: "À vérifier (non comptés)" });
  await expect(unsure).toBeVisible();
  await expect(mails).toContainText("Facture zorglub mystère (e2e08)");
  await expect(page.getByRole("region", { name: /^Documents/ })).toContainText("Impossible de vérifier");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-recherche.png`, fullPage: true });
});

test("annuaire : une question part vers la recherche élaborée, avec les fiches et la preuve", async () => {
  await page.goto("/contacts");
  const field = page.getByLabel("Rechercher ou poser une question");
  await field.fill("Qui ai-je croisé à Zorgville le mois dernier ?");
  await field.press("Enter");
  await expect(page).toHaveURL(/\/recherche\?q=Qui/);
  const contacts = page.getByRole("region", { name: /^Contacts/ });
  await expect(contacts.getByRole("link", { name: "Lou Croisée e2e08" })).toHaveAttribute("href", `/contacts/${person}`);
  await expect(contacts).toContainText("Zorgville, salle e2e08");
  await expect(contacts).toContainText("rencontres confirmées");
});

test("la palette propose « Poser la question » pour toute saisie", async () => {
  await page.goto("/");
  await page.getByRole("button", { name: /Demande à SYLAS/ }).click();
  await page.getByRole("combobox", { name: /Rechercher dans SYLAS/ }).fill("chargeurs zorglub");
  await page.getByRole("option", { name: /Poser la question : « chargeurs zorglub »/ }).click();
  await expect(page).toHaveURL(/\/recherche\?q=chargeurs/);
  await expect(page.getByRole("region", { name: /^Mails/ }).getByRole("link")).toHaveCount(2);
});
