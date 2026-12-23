import { execFileSync } from "node:child_process";
import { test } from "@playwright/test";
import { createPool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";

/**
 * Captures d'écran pour la recette et la documentation, sur les données de
 * démonstration (scripts/demo-seed.ts) : seulement avec
 * SYLAS_E2E_CAPTURES=<dossier>, après les parcours (projet dépendant).
 *
 *   SYLAS_E2E_CAPTURES=/tmp/captures npm run test:e2e
 */
const folder = process.env.SYLAS_E2E_CAPTURES;

test("captures d'écran des lots 1 à 12 (données de démonstration)", async ({ browser }) => {
  test.skip(!folder, "SYLAS_E2E_CAPTURES non défini");
  test.setTimeout(240_000);
  // Le plan 3D de démonstration remplace celui posé par le parcours du lot 10.
  const reset = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  await reset.query(`DELETE FROM homestead_lines; DELETE FROM homestead_heat_options; DELETE FROM homestead_parts`);
  // Les trouvailles du parcours du lot 11 laissent la place à celles de la démonstration.
  await reset.query(`UPDATE items SET archived_at = now() WHERE kind = 'homestead_find' AND archived_at IS NULL`);
  await reset.end();
  // La clé du serveur de test : la santé et le coffre de démonstration se lisent à l'écran.
  execFileSync(process.execPath, ["--import", "tsx", "scripts/demo-seed.ts"], {
    env: { ...process.env, DATABASE_URL: process.env.SYLAS_E2E_DATABASE_URL!, SYLAS_ENCRYPTION_KEYS: E2E_ENCRYPTION_KEYS },
    stdio: "ignore",
  });
  // Zones protégées (santé, coffre) : connexion « récente », comme après Face ID.
  const pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  // La fiche du voyage de démonstration (lot 6).
  const trip = (await pool.query<{ id: string }>(`SELECT id FROM items WHERE source = 'demo' AND external_id = 'demo-voyage-lisbonne'`))
    .rows[0]?.id;
  // La note épinglée et l'espace « Potager » de démonstration (lot 7).
  const note = (await pool.query<{ id: string }>(`SELECT id FROM items WHERE source = 'demo' AND external_id = 'demo-note-terrain'`))
    .rows[0]?.id;
  const space = (
    await pool.query<{ id: string }>(
      `SELECT id FROM items WHERE kind = 'homestead_item' AND title = 'Potager (démo)' AND archived_at IS NULL LIMIT 1`,
    )
  ).rows[0]?.id;
  // Le livre lu de démonstration (lot 8).
  const book = (await pool.query<{ id: string }>(`SELECT id FROM items WHERE source = 'demo' AND external_id = 'demo-livre-lu'`)).rows[0]
    ?.id;
  await pool.end();
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  const page = await context.newPage();
  const desktop = [
    ["01-aujourdhui-matin", "/?moment=matin"],
    ["01b-aujourdhui-journee", "/?moment=journee"],
    ["01c-aujourdhui-soir", "/?moment=soir"],
    ["01d-reglages-systeme", "/reglages/systeme"],
    ["01e-concentration", "/concentration"],
    ["01f-projet-tigerstorm", "/projets/tigerstorm"],
    ["01g-projet-pret", "/projets/pret?periode=1a"],
    ["01h-habitudes-historique", "/journal/historique?periode=mois"],
    ["02-taches", "/taches"],
    ["03-taches-contextes", "/taches?vue=contextes"],
    ["04-agenda", "/agenda"],
    ["05-projets", "/taches/projets"],
    ["06-reglages-agenda", "/reglages/agenda"],
    ["07-reglages-taches", "/reglages/taches"],
    ["08-raccourcis", "/reglages/raccourcis"],
    ["20-mails", "/mails"],
    ["21-mails-commandes", "/mails?vue=commandes"],
    ["22-assistant", "/assistant"],
    ["23-textes", "/assistant/textes"],
    ["24-automatisations", "/automatisations"],
    ["25-hub", "/hub"],
    ["26-reglages-ia", "/reglages/ia"],
    ["27-reglages-mails", "/reglages/mails"],
    ["28-reglages-hub", "/reglages/hub"],
    ["29-reglages-budget", "/reglages/budget"],
    ["40-contacts", "/contacts"],
    ["41-contacts-anniversaires", "/contacts?vue=anniversaires"],
    ["42-organisations", "/contacts/organisations?vue=toutes"],
    ["43-sante", "/sante"],
    ["43b-dossier-medical", "/sante/dossier"],
    ["43c-genome", "/sante/genome"],
    ["44-sante-prises", "/sante/prises"],
    ["45-courses", "/courses"],
    ["46-documents", "/documents"],
    ["47-reglages-contacts", "/reglages/contacts"],
    ["48-reglages-documents", "/reglages/documents"],
    ["60-finances", "/finances"],
    ["61-finances-transactions", "/finances/transactions"],
    ["62-finances-revue", "/finances/revue"],
    ["63-reglages-finances", "/reglages/finances"],
    ["80-sport", "/sport"],
    ["81-sport-seances", "/sport/seances"],
    ["82-sport-plan", "/sport/plan"],
    ["83-sport-progres", "/sport/progres"],
    ["84-sport-materiel", "/sport/materiel"],
    ["85-reglages-sport", "/reglages/sport"],
    ["85b-sport-treks", "/sport/treks"],
    ["86-sante-mesures", "/sante/mesures"],
    ["87-journal", "/journal"],
    ["88-journal-habitudes", "/journal/habitudes"],
    ["A0-voyages", "/voyages"],
    ["A1-voyage", trip ? `/voyages/${trip}` : "/voyages"],
    ["A2-carte", "/voyages/carte"],
    ["A3-lieux", "/voyages/lieux"],
    ["A4-hall-of-fame", "/hall-of-fame"],
    ["A5-billets", "/hall-of-fame/billets"],
    ["A6-objectifs", "/hall-of-fame/objectifs"],
    ["A7-bucket-list", "/hall-of-fame/bucket-list"],
    ["A8-frise", "/hall-of-fame/frise"],
    ["A9-recap", "/hall-of-fame/recap"],
    ["AA-reglages-photos", "/reglages/photos"],
    ["C0-notes", "/notes"],
    ["C1-note", note ? `/notes/${note}` : "/notes"],
    ["C2-modeles", "/notes/modeles"],
    ["C3-citations", "/notes/citations"],
    ["C4-reglages-notes", "/reglages/notes"],
    ["C5-homestead", "/homestead"],
    ["C6-espace", space ? `/homestead/espaces/${space}` : "/homestead"],
    ["C7-potager", "/homestead/potager"],
    ["C8-terrains", "/homestead/terrains"],
    ["C9-dossier", "/homestead/dossier"],
    ["E0-inventaire", "/inventaire"],
    ["E1-livres", "/inventaire/livres"],
    ["E2-livre", book ? `/inventaire/livres/${book}` : "/inventaire/livres"],
    ["E3-objets", "/inventaire/objets"],
    ["E4-wishlist", "/inventaire/wishlist"],
    ["E5-prets", "/inventaire/prets"],
    ["E6-assurance", "/inventaire/assurance"],
    ["G0-maison", "/maison"],
    ["G1-streameo", "/streameo"],
    ["G2-reglages-maison", "/reglages/maison"],
    ["G3-reglages-streameo", "/reglages/streameo"],
  ] as const;
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [name, path] of desktop) {
    await page.goto(path);
    // La carte (lot 6) se dessine après le chargement : attendre ses tuiles quand le fond est posé.
    if (path === "/voyages/carte" && process.env.SYLAS_E2E_MAP_DIR) await page.waitForTimeout(3000);
    await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [name, path] of [
    ["10-iphone-aujourdhui", "/?moment=matin"],
    ["11-iphone-agenda", "/agenda"],
    ["12-iphone-taches", "/taches"],
    ["30-iphone-mails", "/mails"],
    ["31-iphone-assistant", "/assistant"],
    ["32-iphone-hub", "/hub"],
    ["50-iphone-prises", "/sante/prises"],
    ["51-iphone-courses", "/courses"],
    ["52-iphone-contacts", "/contacts"],
    ["53-iphone-documents", "/documents"],
    ["70-iphone-finances", "/finances"],
    ["71-iphone-transactions", "/finances/transactions?vue=a-classer"],
    ["90-iphone-sport", "/sport"],
    ["91-iphone-journal", "/journal"],
    ["B0-iphone-voyages", "/voyages"],
    ["B1-iphone-voyage", trip ? `/voyages/${trip}` : "/voyages"],
    ["B2-iphone-hall-of-fame", "/hall-of-fame"],
    ["B3-iphone-billets", "/hall-of-fame/billets"],
    ["D0-iphone-notes", "/notes"],
    ["D1-iphone-note", note ? `/notes/${note}` : "/notes"],
    ["D2-iphone-homestead", "/homestead"],
    ["D3-iphone-potager", "/homestead/potager"],
    ["F0-iphone-inventaire", "/inventaire"],
    ["F1-iphone-livres", "/inventaire/livres"],
    ["H0-iphone-maison", "/maison"],
    ["H1-iphone-streameo", "/streameo"],
  ] as const) {
    await page.goto(path);
    await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
  }
  // Plan 3D (lot 10) : la vue se dessine après le chargement, puis chaque vue réseau.
  const plan = async (name: string) => {
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
  };
  await page.goto("/homestead/plan");
  await page.getByRole("button", { name: "Ouvrir Maison principale (démo)" }).click();
  await plan("J0-iphone-plan");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/homestead/plan");
  await plan("I0-plan");
  await page.getByRole("button", { name: "Ouvrir Piscine naturelle (démo)" }).click();
  await plan("I1-plan-piscine");
  await page.getByRole("button", { name: "Fermer tout" }).click();
  await page.getByRole("button", { name: "Sans toits" }).click();
  await page.getByRole("button", { name: "Ouvrir Maison principale (démo)" }).click();
  await plan("I2-plan-maison-sans-toits");
  for (const [name, view] of [
    ["I3-plan-electricite", "Électricité"],
    ["I4-plan-eau", "Eau"],
    ["I5-plan-chaleur", "Chaleur"],
  ] as const) {
    await page.getByRole("group", { name: "Vue" }).getByRole("button", { name: view }).click();
    await plan(name);
  }
  await page.getByRole("group", { name: "Vue" }).getByRole("button", { name: "Plan" }).click();
  await page.getByRole("button", { name: "Modifier le plan" }).click();
  await plan("I6-plan-edition");
  // Trouvailles (lot 11) : la boîte « À trier » et la recherche.
  await page.goto("/homestead/trouvailles");
  await page.screenshot({ path: `${folder}/K0-trouvailles.png`, fullPage: true });
  await page.goto("/homestead/trouvailles?theme=water");
  await page.screenshot({ path: `${folder}/K1-trouvailles-eau.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/homestead/trouvailles");
  await page.screenshot({ path: `${folder}/L0-iphone-trouvailles.png`, fullPage: true });
  // Bibliothèque en 3D (lot 12) : les deux maisons, un meuble de près, le plan de « Chez moi ».
  const bookcase = async (name: string) => {
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
  };
  await page.goto("/inventaire/bibliotheque?maison=home");
  await page.screenshot({ path: `${folder}/O0-iphone-bibliotheque.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/inventaire/bibliotheque?maison=home");
  await page.screenshot({ path: `${folder}/M0-bibliotheque.png`, fullPage: true });
  await page.goto("/inventaire/bibliotheque?maison=homestead");
  await page.screenshot({ path: `${folder}/M1-bibliotheque-homestead.png`, fullPage: true });
  await page.goto("/inventaire/bibliotheque?maison=home");
  await page.getByRole("link", { name: "Bibliothèque du salon (démo)" }).click();
  await bookcase("M2-meuble");
  await page.goto("/maison/plan");
  await page.getByRole("button", { name: "Sans toits" }).click();
  await page.getByRole("button", { name: "Ouvrir Bibliothèque du salon (démo)" }).click();
  await bookcase("M3-plan-chez-moi");
  // Objets dans les meubles et déménagement (lot 12B) : une commode qui est une antiquité, une table, les cartons.
  await page.getByRole("button", { name: "Ouvrir Commode du salon (démo)" }).click();
  await bookcase("P0-plan-commode");
  await page.goto("/inventaire/bibliotheque?maison=home");
  await page.getByRole("link", { name: "Commode du salon (démo)" }).click();
  await bookcase("P1-commode-de-pres");
  await page.goto("/inventaire/demenagement");
  await page.screenshot({ path: `${folder}/P2-demenagement.png`, fullPage: true });
  await page.goto("/inventaire/objets");
  await page.screenshot({ path: `${folder}/P3-objets-categories.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/inventaire/demenagement");
  await page.screenshot({ path: `${folder}/P4-iphone-demenagement.png`, fullPage: true });
  // Graphe des notes (ADR 0041) : le temps que les boules se posent.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/notes/graphe");
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${folder}/Q0-graphe-des-notes.png`, fullPage: true });
  await page.goto("/notes");
  await page.getByRole("link", { name: "Potager en buttes (démo)" }).first().click();
  await page.waitForTimeout(3000);
  await page.getByRole("region", { name: "Graphe local" }).screenshot({ path: `${folder}/Q1-graphe-local.png` });
  // Style Givre de nuit (ADR 0057) : le thème « Système » suit l'appareil, ici réglé sur sombre.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [name, path] of [
    ["R0-nuit-aujourdhui", "/"],
    ["R1-nuit-sport", "/sport"],
    ["R2-nuit-mails", "/mails"],
    ["R3-nuit-finances", "/finances"],
  ] as const) {
    await page.goto(path);
    await page.screenshot({ path: `${folder}/${name}.png` });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.screenshot({ path: `${folder}/R4-nuit-iphone-aujourdhui.png` });
  await page.emulateMedia({ colorScheme: "light" });
  await context.close();
});
