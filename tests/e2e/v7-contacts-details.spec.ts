import { expect, test, type Page } from "@playwright/test";
import { addInteractionNote } from "../../src/domains/crm/interactions";
import { createPerson } from "../../src/domains/crm/people";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";
import { openAdd } from "./fenetres";

/**
 * Communication V7, étape 14A : détails, profils, parcours, rubrique privée (IBAN masqué, affiché, copié, QR local) et
 * repères de relation. Données fictives ; IBAN d'exemple des documentations publiques ; aucun paiement.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let lou = "";
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-details-${name}.png`, fullPage: true });
};
const details = () => page.goto(`/contacts/${lou}?onglet=details`);
const box = (name: string) => page.getByRole("dialog", { name });
const privatePanel = () => page.getByRole("region", { name: "Privé", exact: true });

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  // La rubrique privée demande une connexion récente.
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  lou = (await createPerson(pool, { givenName: "Lou", familyName: "Détails (e2e-14a)", inICloud: false }, "owner")).id;
  await addInteractionNote(
    pool,
    lou,
    { kind: "call", occurredAt: new Date(Date.now() - 3 * 86_400_000).toISOString(), note: "Appel fictif" },
    "owner",
  );
});

test.afterAll(async () => {
  await pool?.query("UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-14a)%' AND archived_at IS NULL").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("détails : ajouter, corriger, retrouver dans l'aperçu ; seuls les champs remplis se montrent", async () => {
  await details();
  const panel = page.getByRole("region", { name: /^Détails/ });
  const add = async (field: string, value: string, extra?: string) => {
    await panel.getByRole("button", { name: "Ajouter un détail" }).click();
    const form = box("Ajouter un détail");
    await form.getByLabel("Champ").selectOption({ label: field });
    await form.getByLabel("Valeur", { exact: true }).fill(value);
    if (extra) await form.getByLabel(/facultatif/).fill(extra);
    if (field === "Loisir") await expectNoA11yViolations(page);
    await form.getByRole("button", { name: "Enregistrer" }).click();
    await expect(form).toHaveCount(0);
    await expect(panel.getByRole("listitem").filter({ hasText: field })).toContainText(extra ?? "");
  };
  await add("Loisir", "Escalade");
  await add("Niveau dans une langue", "Néerlandais", "courant");
  await add("Date de la première rencontre", "2024-05-01");
  await add("Fuseau horaire", "Asia/Tokyo");
  await expect(panel.getByRole("listitem").filter({ hasText: "Fuseau horaire" })).toContainText(/il y est \d\d:\d\d/);
  await expect(panel).not.toContainText("Véhicule");
  await panel.getByRole("button", { name: "Corriger Loisir : Escalade" }).click();
  await box("Corriger un détail").getByLabel("Loisir").fill("Escalade en salle");
  await box("Corriger un détail").getByRole("button", { name: "Enregistrer" }).click();
  await expect(panel).toContainText("Escalade en salle");
  await page.goto(`/contacts/${lou}`);
  await expect(page.getByRole("region", { name: /^À savoir/ })).toContainText("Escalade en salle");
  await capture("apercu");
  await expectNoA11yViolations(page);
});

test("profils et parcours : lien public seulement s'il existe, adresse étrangère refusée, poste terminé gardé", async () => {
  await details();
  const panel = page.getByRole("region", { name: /^Profils/ });
  await panel.getByText("Ajouter un profil", { exact: true }).click();
  await panel.getByLabel(/^Profil \(/).fill("https://pirate.example.test/lou");
  await panel.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("pas un profil Instagram");
  await panel.getByLabel(/^Profil \(/).fill("lou.fictive");
  await panel.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(panel.getByRole("link", { name: /^lou\.fictive/ })).toHaveAttribute("href", "https://www.instagram.com/lou.fictive");
  await panel.getByRole("combobox", { name: /^Plateforme/ }).selectOption("discord");
  await panel.getByLabel(/^Profil \(/).fill("lou-du-club");
  await panel.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(panel.getByText("lou-du-club", { exact: true })).toBeVisible();
  await expect(panel.getByRole("link", { name: /lou-du-club/ })).toHaveCount(0);

  await page.goto(`/contacts/${lou}?onglet=organisations`);
  const jobs = page.getByRole("region", { name: /^Organisations/ });
  const job = await openAdd(page, "Un poste ou une fonction");
  await job.getByLabel("Organisation", { exact: true }).fill("Club des détails (e2e-14a)");
  await job.getByLabel(/^Poste/).fill("Trésorière");
  await job.getByRole("button", { name: "Ajouter", exact: true }).click();
  page.once("dialog", (d) => void d.accept());
  await jobs.getByRole("button", { name: /^Terminer Trésorière/ }).click();
  await expect(jobs.getByRole("listitem").filter({ hasText: "Trésorière" })).toContainText("ancienne");
});

// Quatre chiffres seuls (« 7034 ») se retrouvent par hasard dans un identifiant de la page : on cherche l'IBAN
// sous ses formes réelles (entier, avec ou sans espaces, ou masqué) et la note.
const SECRET = /BE68|0754\s?7034|•••• 7034|Confidence fictive/;

test("privé : rien dans la page avant l'ouverture, IBAN masqué, affiché puis remasqué, copié, QR vérifié d'abord", async () => {
  await details();
  const panel = privatePanel();
  await panel.getByText("Notes privées et coordonnées bancaires").click();
  await panel.getByRole("button", { name: "Ajouter une note privée" }).click();
  await box("Note privée").getByLabel("Texte").fill("Confidence fictive");
  await box("Note privée").getByRole("button", { name: "Enregistrer" }).click();
  await expect(panel).toContainText("Confidence fictive");
  await panel.getByRole("button", { name: "Ajouter un compte" }).click();
  const form = box("Coordonnées bancaires");
  await form.getByLabel("IBAN").fill("BE68 5390 0754 7035");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(form.getByRole("alert")).toContainText("IBAN");
  await expectNoA11yViolations(page);
  await form.getByLabel("IBAN").fill("BE68 5390 0754 7034");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(form).toHaveCount(0);

  await page.reload();
  expect(SECRET.test(await page.content())).toBe(false);
  await panel.getByText("Notes privées et coordonnées bancaires").click();
  await expect(panel).toContainText("•••• 7034");
  expect(/BE68|5390\s?0754/.test(await page.content())).toBe(false);
  await panel.getByRole("button", { name: /^Afficher/ }).click();
  await expect(panel.getByText("BE68 5390 0754 7034")).toBeVisible();
  await capture("prive");
  await expectNoA11yViolations(page);
  await panel.getByRole("button", { name: /^Masquer/ }).click();
  await expect(panel.getByText("BE68 5390 0754 7034")).toHaveCount(0);
  await panel.getByRole("button", { name: /^Copier/ }).click();
  await expect(panel.getByText("IBAN copié.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("BE68539007547034");

  await panel.getByRole("button", { name: /^QR/ }).click();
  const qr = box("QR de virement");
  await qr.getByLabel(/^Montant/).fill("12,50");
  await qr.getByLabel(/^Communication/).fill("Cadeau commun");
  await qr.getByRole("button", { name: "Vérifier" }).click();
  await expect(qr.getByRole("list", { name: "À vérifier" })).toContainText(/Lou Détails.*BE68 5390 0754 7034.*12,50/s);
  await expect(qr.getByRole("img")).toHaveCount(0);
  await qr.getByRole("button", { name: "Dessiner le QR" }).click();
  await expect(qr.getByRole("img", { name: /^QR de virement vers Lou/ })).toBeVisible();
  await capture("qr");
  await expectNoA11yViolations(page);
  await qr.getByRole("button", { name: "Fermer" }).click();

  // Replier vide la rubrique ; la recherche n'en sait rien.
  await panel.getByText("Notes privées et coordonnées bancaires").click();
  await expect(panel).not.toContainText("Confidence fictive");
  expect(SECRET.test(await page.content())).toBe(false);
  await page.goto("/recherche?q=Confidence%20fictive");
  await expect(page.getByText(/Détails \(e2e-14a\)/)).toHaveCount(0);
});

test("privé : une connexion ancienne ne suffit pas", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '2 hours'`);
  try {
    expect((await page.request.get(`/api/people/${lou}/prive`)).status()).toBe(403);
    await details();
    await privatePanel().getByText("Notes privées et coordonnées bancaires").click();
    await expect(privatePanel().getByRole("alert")).toContainText("reconfirme ton identité");
    await expect(privatePanel()).not.toContainText("7034");
  } finally {
    await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  }
});

test("repères : fermés par défaut, comptés à l'ouverture ; téléphone en sombre sans débordement", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`/contacts/${lou}?onglet=relation`);
  const panel = page.getByRole("region", { name: "Repères", exact: true });
  await expect(panel.getByRole("table")).toBeHidden();
  await panel.getByText("Statistiques de relation").click();
  await expect(panel.getByRole("list", { name: "Repères" })).toContainText("il y a 3 jours");
  await expect(panel.getByRole("row", { name: /^Appels notés/ })).toBeVisible();
  await capture("reperes");
  await expectNoA11yViolations(page);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(1);
  await details();
  await privatePanel().getByText("Notes privées et coordonnées bancaires").click();
  await expect(privatePanel()).toContainText("•••• 7034");
  await capture("telephone");
  await expectNoA11yViolations(page);
  expect(await overflow()).toBeLessThanOrEqual(1);
});
