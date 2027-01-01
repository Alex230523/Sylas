import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { addDays, localDate } from "../../src/lib/time";
import { awayMode, movieEvening } from "../../src/automations/home-reminders";
import { createTrip } from "../../src/domains/travel/trips";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";
import { FAKE_HA_TOKEN, FakeHomeAssistant } from "../support/fake-home-assistant";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 9 (maison connectée et Streameo) : Home Assistant branché
 * à un faux serveur depuis Réglages › Maison, la page Maison (allumer, régler,
 * lancer une scène ; serrure, alarme et garage seulement lus), les scènes des
 * règles ; Streameo qui envoie ses lectures avec un jeton de portée
 * « streameo » (reprise, historique) ; la soirée Streameo et le mode absence
 * (proposition validée dans l'Assistant, puis annulée). Les règles sont le
 * travail du worker : le test les joue avec le vrai code. Données fictives.
 */
const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
const today = localDate();

test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let ha: FakeHomeAssistant;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  ha = await new FakeHomeAssistant().start();
});

test.afterAll(async () => {
  await ha?.stop();
  await pool?.end();
  await page?.context().close();
});

/** Le panneau d'une pièce (ou d'un groupe) de la page Maison. */
const panel = (title: string) => page.locator("section.panel").filter({ has: page.getByRole("heading", { name: title }) });

test("Home Assistant : branché depuis les réglages, la maison par pièce, gestes permis et appareils seulement lus", async () => {
  await page.goto("/maison");
  await expect(page.getByRole("heading", { name: "Maison", level: 1 })).toBeVisible();
  await expect(page.getByText("Home Assistant n'est pas encore branché.", { exact: false })).toBeVisible();
  await expectNoA11yViolations(page);

  // Un secret : connexion « récente » exigée, comme après Face ID.
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.goto("/reglages/maison");
  await expectNoA11yViolations(page);
  await page.getByLabel("Adresse de Home Assistant sur le NAS").fill(ha.url);
  await page.getByLabel("Jeton d'accès longue durée").fill(FAKE_HA_TOKEN);
  await page.getByRole("button", { name: "Brancher Home Assistant" }).click();
  await expect(page.getByText("Home Assistant 2026.11.3 branché : 15 appareils lus.")).toBeVisible();

  await page.goto("/maison");
  const salon = panel("Salon");
  await expect(salon.getByText("Lampe du salon").first()).toBeVisible();
  await expectNoA11yViolations(page);
  await salon.getByRole("button", { name: "Allumer : Lampe du salon" }).click();
  await expect(salon.getByRole("button", { name: "Éteindre : Lampe du salon" })).toBeVisible();
  expect(ha.calls.at(-1)).toEqual({ domain: "light", service: "turn_on", body: { entity_id: "light.salon" } });

  // Un curseur ne se « remplit » pas : on pose sa valeur comme le ferait la souris.
  await salon.getByLabel(/Luminosité .* : Lampe du salon/).evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "30");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await salon.getByRole("button", { name: "Régler la luminosité : Lampe du salon" }).click();
  await expect.poll(() => ha.calls.at(-1)?.body).toEqual({ brightness_pct: 30, entity_id: "light.salon" });
  await salon.getByRole("button", { name: "+0,5 °C : Thermostat salon" }).click();
  await expect.poll(() => ha.calls.at(-1)?.body).toEqual({ temperature: 21.5, entity_id: "climate.salon" });

  // Serrure, alarme et garage : lus, jamais pilotés.
  await expect(page.getByText("Les serrures et l'alarme ne se pilotent pas depuis SYLAS : ouvre Home Assistant.").first()).toBeVisible();
  await expect(panel("Garage").getByRole("button", { name: /Ouvrir : Porte du garage/ })).toHaveCount(0);
  const forbidden = await page.request.post("/api/maison/action", {
    data: { entityId: "lock.porte_entree", service: "unlock" },
    headers: { origin: E2E_BASE_URL },
  });
  expect(forbidden.status()).toBe(403);

  // Une scène, et l'épingle en tête de page.
  await panel("Scènes").getByRole("button", { name: "Lancer : Absence" }).click();
  await expect.poll(() => ha.calls.at(-1)?.body).toEqual({ entity_id: "scene.absence" });
  await panel("Cuisine").getByRole("button", { name: "Épingler : Cafetière" }).click();
  await expect(panel("Épinglés").getByText("Cafetière").first()).toBeVisible();

  // ADR 0059 : l'historique d'un capteur d'ambiance choisi, sa courbe, puis arrêt et effacement.
  const ambiance = panel("Qualité de l'air et environnement");
  await expect(ambiance.getByText(/Aucun capteur suivi/)).toBeVisible();
  await ambiance.getByText(/Choisir un capteur à suivre/).click();
  // Un compteur d'électricité ou une fenêtre ne se proposent pas : seulement l'ambiance d'une pièce.
  await expect(ambiance.getByRole("button", { name: /Garder l'historique/ })).toHaveCount(1);
  await ambiance.getByRole("button", { name: "Garder l'historique : Température bureau" }).click();
  await expect(ambiance.getByText("pas encore de relevé")).toBeVisible();
  // Deux relevés fictifs (hier et aujourd'hui), comme le ferait le relevé de 5 minutes.
  await pool.query(
    `INSERT INTO home_sensor_readings (entity_id, measured_at, value)
     VALUES ('sensor.temperature_bureau', date_trunc('hour', now()) - interval '1 day', 18.6), ('sensor.temperature_bureau', date_trunc('hour', now()), 19.4)`,
  );
  await page.reload();
  await expect(ambiance.getByText(/19,4 °C · /)).toBeVisible();
  await expect(ambiance.getByRole("img", { name: /^Température bureau \(moyenne du jour\).*2 jours mesurés/ })).toBeVisible();
  // La journée heure par heure : une seule heure relevée sur 24, les autres dites sans relevé (jamais un zéro).
  await expect(
    ambiance.getByRole("img", {
      name: /^Température bureau \(24 dernières heures, par heure\) : 1 heure relevée sur 24.*23 heures sans relevé/,
    }),
  ).toBeVisible();
  await expect(ambiance.getByText(/2 relevés gardés/)).toBeVisible();
  await expectNoA11yViolations(page);
  await ambiance.getByLabel("Garder l'historique (jours)").fill("30");
  await ambiance.getByRole("button", { name: "Enregistrer" }).click();
  await expect(ambiance.getByText("Durée de garde enregistrée.")).toBeVisible();
  await ambiance.getByRole("button", { name: "Arrêter le relevé : Température bureau" }).click();
  await expect(ambiance.getByText(/relevé arrêté/)).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await ambiance.getByRole("button", { name: "Effacer l'historique : Température bureau" }).click();
  await expect(ambiance.getByText(/Aucun capteur suivi/)).toBeVisible();
  expect((await pool.query(`SELECT 1 FROM home_sensor_readings`)).rowCount).toBe(0);
});

test("réglages des règles : scènes de la soirée et du mode absence", async () => {
  await page.goto("/reglages/maison");
  await page.getByLabel("Scène quand un film commence (le soir)").selectOption({ label: "Soirée film" });
  await page.getByLabel("Scène au départ").selectOption({ label: "Absence" });
  await page.getByLabel("Scène le jour du retour").selectOption({ label: "Retour" });
  await page.getByRole("button", { name: "Enregistrer les réglages" }).click();
  await expect(page.getByText("Réglages enregistrés.")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("Streameo : un jeton de portée « streameo », les lectures envoyées, la reprise et l'historique, la soirée", async () => {
  await page.goto("/streameo");
  await expect(page.getByRole("heading", { name: "Streameo", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/reglages/raccourcis");
  await page.getByLabel("Nom de l'appareil").fill("Streameo (e2e)");
  await page.getByLabel("Portée").selectOption("streameo");
  await page.getByRole("button", { name: "Créer un jeton" }).click();
  const token = (await page.locator("code.token").textContent())!.trim();
  await page.getByRole("button", { name: "J'ai copié le jeton" }).click();

  const send = (events: unknown[], bearer = token) =>
    page.request.post("/api/capture/streameo", { data: { events }, headers: { authorization: `Bearer ${bearer}` } });
  const profile = { id: "p-alex", name: "Alex" };
  const film = { id: "film-e2e", kind: "movie", title: "Film fictif e2e", durationSeconds: 6000 };
  const episode = {
    id: "ep-e2e",
    kind: "episode",
    title: "Le départ",
    seriesTitle: "Série fictive",
    season: 1,
    episode: 2,
    durationSeconds: 2700,
  };
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

  expect((await send([{ id: "x", type: "started", at: at(1), profile, media: film }], "sylas_cap_inconnu")).status()).toBe(401);
  const sent = await send([
    { id: "e2e-1", type: "started", at: at(50), profile, media: episode },
    { id: "e2e-2", type: "finished", at: at(5), profile, media: episode, positionSeconds: 2700 },
    { id: "e2e-3", type: "progress", at: at(2), profile, media: film, positionSeconds: 1800 },
  ]);
  expect(await sent.json()).toEqual({ ok: true, accepted: 3, duplicates: 0 });
  expect(
    await (await send([{ id: "e2e-3", type: "progress", at: at(2), profile, media: film, positionSeconds: 1800 }])).json(),
  ).toMatchObject({
    duplicates: 1,
  });

  await page.goto("/streameo");
  const resume = panel("Reprendre");
  await expect(resume.getByText("Film fictif e2e").first()).toBeVisible();
  await expect(resume.getByRole("progressbar", { name: "Vu à 30 % : Film fictif e2e" })).toBeVisible();
  await expect(panel("Historique").getByText("Série fictive — S1 · É2 : Le départ").first()).toBeVisible();
  await expectNoA11yViolations(page);

  // Soirée : un film lancé en direct pose la scène choisie (le test fixe « le soir »).
  await send([{ id: "e2e-4", type: "started", at: at(0), profile, media: film, positionSeconds: 1800 }]);
  const calls = ha.calls.length;
  const run = await movieEvening(pool, keyring, "automation:soiree-streameo", new Date(), false, { evening: () => true });
  expect(run.applied).toEqual(["start"]);
  expect(ha.calls.slice(calls)).toEqual([{ domain: "scene", service: "turn_on", body: { entity_id: "scene.soiree_film" } }]);
  await page.goto("/maison");
  await expect(panel("Salon").getByText("ALLUMÉ · 20 %")).toBeVisible();
});

test("mode absence : proposé avant le voyage, validé dans l'Assistant, visible dans Maison, annulé", async () => {
  await createTrip(pool, { title: "Voyage fictif e2e", startsOn: addDays(today, 1), endsOn: addDays(today, 4) }, "owner");
  const run = await awayMode(pool, keyring, "automation:mode-absence", today, false);
  expect(run.proposed).toEqual(["Voyage fictif e2e"]);

  await page.goto("/assistant");
  const card = page.locator(".proposal", { hasText: "Mode absence pour « Voyage fictif e2e »" });
  await expect(card).toBeVisible();
  await expectNoA11yViolations(page);
  await card.getByRole("button", { name: /^Valider/ }).click();
  await expect
    .poll(
      async () => (await pool.query<{ status: string }>(`SELECT status FROM ai_proposals WHERE kind = 'set_away_mode'`)).rows[0]?.status,
    )
    .toBe("accepted");

  await page.goto("/maison");
  const absence = panel("Mode absence");
  await expect(absence.getByRole("link", { name: "Voyage fictif e2e" })).toBeVisible();
  await expect(absence.getByText(/absence au départ · retour prévu/)).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await absence.getByRole("button", { name: "Annuler le mode absence : Voyage fictif e2e" }).click();
  await expect.poll(async () => (await pool.query(`SELECT 1 FROM home_away_plans WHERE cancelled_at IS NOT NULL`)).rowCount).toBe(1);
  await page.reload();
  await expect(panel("Mode absence").getByText("Aucun voyage en mode absence.", { exact: false })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("Exports (lot 20) : l'historique Netflix rejoint celui de Streameo, une seule fois", async () => {
  // Un nom ASCII dans le dossier temporaire : setInputFiles ne fait rien, sans erreur, d'un chemin accentué.
  const file = join(tmpdir(), "sylas-e2e-viewing-activity.csv");
  await writeFile(
    file,
    [
      "Profile Name,Start Time,Duration,Attributes,Title,Supplemental Video Type,Device Type,Bookmark,Latest Bookmark,Country",
      "Alex,2026-11-02 20:14:07,01:52:10,,Film Netflix e2e,,Apple TV,01:52:10,01:52:10,BE (Belgium)",
      "Alex,2026-11-03 20:00:00,00:02:00,,Film Netflix e2e,TRAILER,Apple TV,00:02:00,00:02:00,BE (Belgium)",
    ].join("\n"),
  );
  await page.goto("/reglages/imports");
  await expect(page.getByRole("heading", { name: "Exports de tes services", level: 1 })).toBeVisible();
  const netflix = page.getByRole("region", { name: "Netflix" });
  await netflix.getByLabel("Fichier ViewingActivity.csv").setInputFiles(file);
  await netflix.getByRole("button", { name: "Importer l'historique" }).click();
  await expect(netflix.getByRole("status")).toContainText("1 film et 0 épisode ajoutés à ton historique");
  await expectNoA11yViolations(page);

  await netflix.getByLabel("Fichier ViewingActivity.csv").setInputFiles(file);
  await netflix.getByRole("button", { name: "Importer l'historique" }).click();
  await expect(netflix.getByRole("status")).toContainText("1 titre déjà importé");

  await page.goto("/streameo");
  await expect(panel("Historique").getByText("Film Netflix e2e").first()).toBeVisible();
});

test("Exports (lot 20) : les commandes Amazon attendent leur tri, l'objet ajouté a sa garantie", async () => {
  const file = join(tmpdir(), "sylas-e2e-amazon-orders.csv");
  await writeFile(
    file,
    [
      "Website,Order ID,Order Date,Currency,Unit Price,ASIN,Quantity,Order Status,Product Name",
      "Amazon.fr,405-0000009-0000001,2026-03-15T10:22:33Z,EUR,89.99,B0E2EAAAAA,1,Closed,Perceuse Amazon e2e",
      "Amazon.fr,405-0000009-0000002,2026-04-02T10:00:00Z,EUR,4.50,B0E2EBBBBB,4,Closed,Piles Amazon e2e",
      "Amazon.fr,405-0000009-0000003,2026-04-03T10:00:00Z,EUR,9.90,B0E2ECCCCC,1,Closed,Filtres Amazon e2e",
    ].join("\n"),
  );
  await page.goto("/reglages/imports");
  const amazon = page.getByRole("region", { name: "Amazon", exact: true });
  await amazon.getByLabel("Fichier Retail.OrderHistory.1.csv").setInputFiles(file);
  await amazon.getByRole("button", { name: "Importer les commandes" }).click();
  await expect(amazon.getByRole("status")).toContainText("3 articles à trier");

  const sorting = page.getByRole("region", { name: /Commandes Amazon à trier/ });
  const line = (name: string) => sorting.getByRole("listitem").filter({ hasText: name });
  await expect(line("Perceuse Amazon e2e")).toBeVisible();
  await expectNoA11yViolations(page);
  await sorting.getByRole("button", { name: "Ignorer : Piles Amazon e2e" }).click();
  await expect(line("Piles Amazon e2e")).toHaveCount(0);
  await sorting.getByRole("button", { name: "+ Inventaire : Perceuse Amazon e2e" }).click();
  await expect(line("Perceuse Amazon e2e")).toHaveCount(0);
  await sorting.getByRole("button", { name: "Ignorer l'article restant" }).click();
  await sorting.getByRole("button", { name: "Oui, tout ignorer" }).click();
  await expect(page.getByRole("region", { name: /Commandes Amazon à trier/ })).toHaveCount(0);

  await page.goto("/inventaire/objets?q=Perceuse%20Amazon%20e2e");
  await page
    .getByRole("link", { name: /Perceuse Amazon e2e/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Modifier la fiche" }).click();
  await expect(page.locator('input[name="warrantyUntil"]')).toHaveValue("2028-03-15");
});

test("Exports (lot 20) : les villes des trajets Uber rejoignent la carte, sans doublon", async () => {
  const file = join(tmpdir(), "sylas-e2e-trips-data.csv");
  await writeFile(
    file,
    [
      "City,Trip or Order Status,Begin Trip Time,Dropoff Lat,Dropoff Lng,Dropoff Address,Fare Amount,Fare Currency",
      'Reykjavik e2e,COMPLETED,2026-08-01 10:00:00 +0000 UTC,64.14,-21.94,"Laugavegur 1, 101 Reykjavik, Iceland",30,EUR',
      "Reykjavik e2e,CANCELED,2026-08-02 10:00:00 +0000 UTC,,,,0,EUR",
    ].join("\n"),
  );
  await page.goto("/reglages/imports");
  const rides = page.getByRole("region", { name: "Uber et Bolt" });
  await rides.getByLabel("Fichier des courses").setInputFiles(file);
  await rides.getByRole("button", { name: "Importer les villes" }).click();
  await expect(rides.getByRole("status")).toContainText("1 course dans 1 ville, dont 1 nouvelle sur la carte");
  await rides.getByLabel("Fichier des courses").setInputFiles(file);
  await rides.getByRole("button", { name: "Importer les villes" }).click();
  await expect(rides.getByRole("status")).toContainText("dont 0 nouvelle sur la carte");

  await page.goto("/voyages/lieux");
  await expect(page.getByText("Reykjavik e2e").first()).toBeVisible();
  // Un seul lieu : une seule commande « Modifier » à son nom.
  await expect(page.getByText("« Reykjavik e2e »")).toHaveCount(1);
});
