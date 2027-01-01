import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { localDate, localTime } from "../../src/lib/time";
import { gardenCalendar, summarizeMemos } from "../../src/automations/knowledge-reminders";
import { createLocalEvent } from "../../src/domains/calendar/events";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_FAKE_AI_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { FakeAnthropicRemote, reply } from "../support/fake-anthropic";
import { expectNoA11yViolations } from "./a11y";
import { openAdd, openOnly } from "./fenetres";

/**
 * Parcours du lot 7 (notes et Homestead) : une note écrite dans l'éditeur à
 * blocs (« / » pour un bloc, « [[ » pour relier une autre note) et son
 * rétrolien ; la recherche par mots ; une citation devenue citation du jour ;
 * la note de réunion d'un événement, puis un mémo dicté sur l'iPhone et son
 * compte rendu (faux Claude) avec la tâche proposée ; le Homestead : un
 * espace, un élément, une plante et la tâche du mois, un terrain noté, le
 * dossier imprimable. Les règles sont le travail du worker : le test les
 * joue avec le vrai code. Données fictives.
 */
const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
const today = localDate();
const month = Number(today.slice(5, 7));
const ai = new FakeAnthropicRemote(E2E_FAKE_AI_URL);

test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
});

test.afterAll(async () => {
  await pool?.end();
  await page?.context().close();
});

/** Le contenu de la note (l'éditeur à blocs). */
const editor = () => page.getByRole("textbox", { name: "Contenu de la note" });

async function newNote(title: string, template?: string): Promise<string> {
  await page.goto("/notes");
  if (template) await page.getByLabel("Modèle").selectOption({ label: template });
  await page.getByRole("button", { name: "Nouvelle note" }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  await page.getByLabel("Titre", { exact: true }).fill(title);
  return new URL(page.url()).pathname;
}

/** L'enregistrement automatique est passé (1,5 s après la dernière frappe). */
async function saved() {
  await expect(page.getByRole("status").filter({ hasText: /^Enregistré à/ })).toBeVisible({ timeout: 10_000 });
}

test("notes : éditeur à blocs, [[lien]] vers une autre note et rétrolien, recherche par mots", async () => {
  await page.goto("/notes");
  await expect(page.getByRole("heading", { name: "Notes", level: 1 })).toBeVisible();
  // Sans service d'empreintes (tests), la recherche par le sens est indisponible et le dit.
  await expect(page.getByRole("radio", { name: "Par le sens" })).toBeDisabled();
  await expectNoA11yViolations(page);

  const first = await newNote("Atelier potager (e2e)");
  await editor().click();
  await page.keyboard.type("Semer les tomates cerises en mars.");
  await page.keyboard.press("Enter");
  // « / » ouvre les blocs : une liste de cases à cocher.
  await page.keyboard.type("/cases");
  await expect(page.getByRole("option", { name: /Cases à cocher/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Acheter des graines");
  await saved();
  await expect(editor().locator('ul[data-type="taskList"]')).toContainText("Acheter des graines");
  await expectNoA11yViolations(page);

  const second = await newNote("Suite de l'atelier (e2e)");
  await editor().click();
  await page.keyboard.type("Voir ");
  await page.keyboard.type("[[Atelier pot");
  await expect(page.getByRole("option", { name: /Atelier potager \(e2e\)/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await saved();
  await expect(editor().locator("a.mention")).toHaveText("[[Atelier potager (e2e)]]");
  await page.reload();
  await expect(page.getByRole("region", { name: /Mentionne/ }).getByRole("link", { name: "Atelier potager (e2e)" })).toBeVisible();

  await page.goto(first);
  await expect(page.getByRole("heading", { name: "Atelier potager (e2e)", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: /Rétroliens/ }).getByRole("link", { name: "Suite de l'atelier (e2e)" })).toBeVisible();
  await expect(editor()).toContainText("Semer les tomates cerises");
  await page.getByRole("button", { name: "Épingler" }).click();
  await expect(page.getByText("Note épinglée.")).toBeVisible();

  await page.goto("/notes");
  await page.getByLabel("Chercher dans les notes").fill("tomate");
  await page.getByRole("button", { name: "Chercher", exact: true }).click();
  await page.waitForURL(/q=tomate/);
  const results = page.getByRole("region", { name: /Résultats pour « tomate »/ });
  await expect(results.getByRole("link", { name: "Atelier potager (e2e)" })).toBeVisible();
  await expect(results.getByRole("link", { name: "Suite de l'atelier (e2e)" })).toHaveCount(0);
  expect(second).not.toBe(first);
});

test("notes d'un projet : rangée dans Tigerstorm, ligne → tâche, fenêtre du projet, note rapide du cockpit", async () => {
  const path = await newNote("Saison prochaine (e2e)");
  await page.getByRole("combobox", { name: /^Projet/ }).selectOption({ label: "Tigerstorm" });
  await editor().click();
  await page.keyboard.type("Réserver la salle pour le tournoi");
  await page.getByRole("button", { name: /transformer la ligne en tâche/i }).click();
  await expect(page.getByRole("status").filter({ hasText: /Tâche créée/ })).toBeVisible();
  await expect(editor().locator("a.mention")).toHaveText("[[Réserver la salle pour le tournoi]]");
  await expectNoA11yViolations(page);

  // La tâche est dans le projet de la note.
  const taskId = (await editor().locator("a.mention").getAttribute("data-id"))!;
  const task = (await pool.query<{ context_id: string }>(`SELECT context_id FROM items WHERE id = $1`, [taskId])).rows[0]!;
  expect(task.context_id).toBe("tigerstorm");

  await page.goto("/notes?projet=tigerstorm");
  await expect(
    page.getByRole("region", { name: /Notes de Tigerstorm/ }).getByRole("link", { name: "Saison prochaine (e2e)" }),
  ).toBeVisible();
  await expect(page.getByRole("combobox", { name: /^Projet/ })).toHaveValue("tigerstorm");
  await expectNoA11yViolations(page);

  await page.goto("/projets/tigerstorm");
  // Plan unique 30 : les notes du projet sont sous les indicateurs, repliées.
  const notes = page.locator("details.pw-fold");
  await notes.getByText(/^Notes \(\d+\)$/).click();
  await expect(notes.getByRole("link", { name: "Saison prochaine (e2e)" })).toBeVisible();
  await notes.getByRole("link", { name: "Notes de Tigerstorm" }).click();
  await page.waitForURL(/projet=tigerstorm/);

  // La note rapide du cockpit : #tigerstorm la range dans le projet.
  await page.goto("/");
  const capture = page.getByRole("region", { name: "Capture rapide" });
  await capture.getByRole("button", { name: "Note", exact: true }).click();
  await capture.getByLabel("Note rapide").fill("Idée de sponsor #tigerstorm\nAppeler la brasserie fictive");
  await capture.getByRole("button", { name: "Noter" }).click();
  await expect(capture.getByRole("status").filter({ hasText: "Note enregistrée." })).toBeVisible();
  await expectNoA11yViolations(page);
  await capture.getByRole("link", { name: "Ouvrir « Idée de sponsor »" }).click();
  await expect(page.getByRole("heading", { name: "Idée de sponsor", level: 1 })).toBeVisible();
  await expect(editor()).toContainText("Appeler la brasserie fictive");
  await expect(page.getByRole("combobox", { name: /^Projet/ })).toHaveValue("tigerstorm");
  expect(path).toMatch(/^\/notes\//);
});

test("graphe des notes : les boules, la même chose en liste, le graphe local d'une note", async () => {
  await page.goto("/notes/graphe");
  await expect(page.getByRole("heading", { name: "Graphe des notes", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Notes" }).getByRole("link", { name: "Graphe" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("img", { name: /^Graphe de \d+ notes et éléments reliés par [1-9]\d* liens?/ })).toBeVisible();
  // La toile est bien dessinée (des boules et des traits, pas un cadre vide).
  const canvas = page.locator(".note-graph-stage canvas");
  await expect
    .poll(() =>
      canvas.evaluate((c: HTMLCanvasElement) => {
        const data = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
        let painted = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i]) painted++;
        return painted;
      }),
    )
    .toBeGreaterThan(100);
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Liste" }).click();
  const atelier = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: "Atelier potager (e2e)", exact: true }) })
    .first();
  await expect(atelier.getByRole("link", { name: "Suite de l'atelier (e2e)" })).toBeVisible();
  await expectNoA11yViolations(page);

  await atelier.getByRole("link", { name: "Atelier potager (e2e)", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Atelier potager (e2e)", level: 1 })).toBeVisible();
  const local = page.getByRole("region", { name: "Graphe local" });
  await expect(local.getByRole("img", { name: /^Graphe de 2 notes et éléments reliés par 1 lien/ })).toBeVisible();
  await expect(local.getByRole("link", { name: "Tout le graphe" })).toBeVisible();
});

test("citation du jour", async () => {
  await page.goto("/notes/citations");
  await expect(page.getByRole("heading", { name: "Citations", level: 1 })).toBeVisible();
  await openOnly(page, "Ajouter une citation");
  await page.getByLabel("Citation", { exact: true }).fill("Le meilleur moment pour planter un arbre, c'est maintenant (e2e).");
  await page.getByLabel("Auteur (facultatif)").fill("Proverbe");
  await page.getByRole("button", { name: "Ajouter la citation" }).click();
  await expect(page.getByText("Citation ajoutée.")).toBeVisible();
  await expectNoA11yViolations(page);
  // Une seule citation : c'est forcément celle du jour, sur la page Aujourd'hui aussi (le matin, près de la météo).
  await page.goto("/?moment=matin");
  await expect(page.locator(".briefing-quote").getByText(/planter un arbre, c'est maintenant/)).toBeVisible();
});

test("réunion : note de l'événement, puis mémo dicté sur l'iPhone et compte rendu proposé", async () => {
  // Commencée il y a une minute : la plus récente des réunions en cours, même si un parcours précédent
  // a planifié un bloc dans l'agenda un peu plus tôt (le mémo se range dans la plus récente).
  const start = new Date(Date.now() - 60_000);
  const event = await createLocalEvent(
    pool,
    { title: "Point fournisseur (e2e)", startDate: localDate(start), startTime: localTime(start), durationMinutes: 60 },
    "owner",
  );
  await page.goto(`/agenda/evenements/${event.id}`);
  await page.getByRole("button", { name: "Prendre des notes" }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("region", { name: /Réunion/ }).getByRole("link", { name: "Point fournisseur (e2e)" })).toBeVisible();
  await expect(editor()).toContainText("Ordre du jour");
  await page.goto(`/agenda/evenements/${event.id}`);
  await expect(page.getByRole("link", { name: "Note de réunion" })).toBeVisible();

  // Le raccourci de l'iPhone : un jeton « notes » et le texte dicté.
  await page.goto("/reglages/raccourcis");
  await page.getByLabel("Nom de l'appareil").fill("iPhone e2e (mémos)");
  await page.getByLabel("Portée").selectOption("notes");
  await page.getByRole("button", { name: "Créer un jeton" }).click();
  const token = (await page.locator("code.token").textContent())!.trim();
  await page.getByRole("button", { name: "J'ai copié le jeton" }).click();
  const memo = await page.request.post("/api/capture/note", {
    headers: { authorization: `Bearer ${token}` },
    data: { texte: "On garde le fournisseur. Je dois envoyer le bon de commande avant vendredi." },
  });
  expect(memo.status()).toBe(201);
  const { id } = (await memo.json()) as { id: string };
  // Un autre jeton n'ouvre pas cette porte.
  expect(
    (await page.request.post("/api/capture/note", { headers: { authorization: "Bearer sylas_cap_faux" }, data: { texte: "x" } })).status(),
  ).toBe(401);

  await page.goto(`/notes/${id}`);
  await expect(page.getByRole("heading", { name: "Mémo — Point fournisseur (e2e)", level: 1 })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Compte rendu en cours de rédaction" })).toBeVisible();

  // La règle « Compte rendu de réunion » (worker) : Claude résume, la tâche est PROPOSÉE.
  await ai.queue(
    reply.json({
      summary: "Le fournisseur est confirmé.",
      decisions: ["Garder le fournisseur actuel"],
      tasks: [{ title: "Envoyer le bon de commande (e2e)", dueOn: "" }],
    }),
  );
  const run = await summarizeMemos(
    pool,
    { keyring, env: { SYLAS_ANTHROPIC_BASE_URL: E2E_FAKE_AI_URL } },
    "automation:compte-rendu-reunion",
    today,
    false,
  );
  expect(run.summarized).toEqual([id]);
  await page.reload();
  await expect(editor()).toContainText("Le fournisseur est confirmé.");
  await expect(editor()).toContainText("Garder le fournisseur actuel");
  await expectNoA11yViolations(page);
  await page.goto("/assistant");
  await expect(page.getByText(/Envoyer le bon de commande \(e2e\)/).first()).toBeVisible();
});

test("Homestead : espace, élément, plante et tâche du mois, terrain noté, dossier", async () => {
  await page.goto("/homestead");
  await expect(page.getByRole("heading", { name: "Homestead", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);
  const space = await openAdd(page, "Un espace");
  await space.getByLabel("Espace", { exact: true }).fill("Potager (e2e)");
  await space.getByLabel("Phase").fill("1");
  await space.getByLabel("Budget en euros (facultatif)").fill("1500");
  await space.getByRole("checkbox", { name: "Jardin" }).check();
  await space.getByRole("checkbox", { name: "Nourriture" }).check();
  await space.getByRole("button", { name: "Ajouter l'espace" }).click();
  // Un espace créé s'ouvre : on y ajoute ses éléments, l'espace déjà coché.
  await page.waitForURL(/\/homestead\/espaces\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Potager (e2e)", level: 1 })).toBeVisible();
  const element = page.getByRole("region", { name: /Éléments à prévoir/ });
  await element.getByRole("button", { name: "Ajouter un élément" }).click();
  await element.getByLabel("Élément", { exact: true }).fill("Bac de culture (e2e)");
  await element.getByLabel("Coût estimé en euros (facultatif)").fill("120");
  await expect(element.getByRole("checkbox", { name: "Potager (e2e)" })).toBeChecked();
  await element.getByRole("button", { name: "Ajouter l'élément" }).click();
  await expect(page.getByText("Élément ajouté.")).toBeVisible();
  // « .first() » : le nom revient aussi dans le libellé caché du bouton « Retirer ».
  await expect(element.getByText("Bac de culture (e2e)").first()).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/homestead");
  const zones = page.getByRole("region", { name: /Zones et systèmes/ });
  await expect(zones.getByText("Nourriture")).toBeVisible();
  await expect(zones.getByRole("columnheader", { name: "Avancement du budget" })).toBeVisible();
  await expect(page.getByRole("region", { name: /Espaces par phase/ }).getByRole("link", { name: "Potager (e2e)" })).toBeVisible();

  await page.goto("/homestead/potager");
  await expect(page.getByRole("heading", { name: "Potager", level: 1 })).toBeVisible();
  const plant = await openOnly(page, "Ajouter une plante");
  await plant.getByLabel("Plante", { exact: true }).fill("Tomate cerise (e2e)");
  await plant.getByLabel("État").selectOption("to_buy");
  const monthLabel = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."][month - 1]!;
  await plant.getByRole("group", { name: "Semis" }).getByRole("checkbox", { name: monthLabel, exact: true }).check();
  await plant.getByRole("button", { name: "Ajouter la plante" }).click();
  await expect(page.getByText("Plante ajoutée.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Tomate cerise \(e2e\)/ })).toContainText("Semer");
  await expectNoA11yViolations(page);

  // La règle « Calendrier potager » (worker) : une tâche ce mois-ci, une seule.
  await gardenCalendar(pool, "automation:calendrier-potager", today, false);
  await gardenCalendar(pool, "automation:calendrier-potager", today, false);
  // Échéance le 15 du mois, ou aujourd'hui à partir du 15 : « À venir » avant, « Aujourd'hui » ensuite.
  await page.goto(today.slice(8) < "15" ? "/taches?vue=a-venir" : "/taches?vue=aujourdhui");
  await expect(page.getByRole("link", { name: /Tomate cerise \(e2e\)/ })).toHaveCount(1);

  await page.goto("/homestead/terrains");
  await expect(page.getByRole("heading", { name: "Terrains", level: 1 })).toBeVisible();
  const criteria = page.getByRole("region", { name: /Critères/ });
  await criteria.getByRole("button", { name: "Modifier les critères" }).click();
  await criteria.getByLabel("Prix maximum en euros").fill("120000");
  await criteria.getByLabel("Surface minimum en m²").fill("5000");
  await criteria.getByRole("button", { name: "Enregistrer les critères" }).click();
  await expect(page.getByText("Critères enregistrés.")).toBeVisible();
  const add = await openOnly(page, "Ajouter une annonce");
  await add.getByLabel("Adresse de l'annonce (facultatif)").fill("https://immo.example.test/terrain-e2e");
  await add.getByLabel("Commune").fill("Durbuy");
  await add.getByLabel("Prix en euros").fill("90000");
  await add.getByLabel("Surface en m²").fill("7500");
  await add.getByRole("button", { name: "Ajouter l'annonce" }).click();
  await expect(page.getByText("Annonce ajoutée.")).toBeVisible();
  const rate = page.getByRole("form", { name: /Trier l'annonce « Terrain 7/ });
  await rate.getByLabel("Isolement").selectOption("4");
  await rate.getByLabel("Accès").selectOption("5");
  await rate.getByRole("button", { name: /Enregistrer/ }).click();
  await expect(page.getByText("Annonce enregistrée.")).toBeVisible();
  await expect(page.getByText(/^note \d+ sur 100, sur 4 critères$/)).toHaveCount(1);
  await expectNoA11yViolations(page);

  await page.goto("/homestead/dossier");
  await expect(page.getByRole("heading", { name: "Dossier de transmission du Homestead", level: 1 })).toBeVisible();
  await expect(page.getByText("Potager (e2e)").first()).toBeVisible();
  await expect(page.getByText("Tomate cerise (e2e)").first()).toBeVisible();
  await expectNoA11yViolations(page);
});
