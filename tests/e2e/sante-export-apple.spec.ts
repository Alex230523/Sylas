import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { addDays, localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { gpxTrack } from "../support/gpx";
import { makeZip } from "../support/zip";
import { expectNoA11yViolations } from "./a11y";

/**
 * Tout l'historique de l'app Santé d'Apple, déposé dans Santé › Importer (01/01/2027) : l'archive est ouverte
 * dans le navigateur, vérifiée sans rien garder, puis importée par lots ; rejouée, elle ne double rien.
 * Export FICTIF, fabriqué ici, daté d'il y a plus d'un an pour ne toucher aucun autre parcours.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const day1 = addDays(localDate(), -460);
const day2 = addDays(day1, 1);
const start = new Date(`${day1}T16:30:00Z`);
const record = (day: string, time: string, value: number, source = "Téléphone fictif") =>
  ` <Record type="HKQuantityTypeIdentifierStepCount" sourceName="${source}" unit="count" startDate="${day} ${time}:00 +0000" endDate="${day} ${time}:30 +0000" value="${value}"/>`;
const xml = [
  `<?xml version="1.0" encoding="UTF-8"?>`,
  `<HealthData locale="fr_BE">`,
  ` <ExportDate value="${localDate()} 10:00:00 +0100"/>`,
  record(day1, "08:00", 800),
  record(day1, "18:00", 200),
  // Une montre fictive compte les mêmes pas : ils ne s'ajoutent pas à ceux du téléphone.
  record(day1, "08:00", 700, "Montre fictive"),
  record(day2, "09:00", 500),
  ` <Record type="HKQuantityTypeIdentifierWalkingSpeed" sourceName="Téléphone fictif" unit="km/hr" startDate="${day1} 08:00:00 +0000" endDate="${day1} 08:01:00 +0000" value="4.2"/>`,
  ` <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30" durationUnit="min" sourceName="Course fictive (e2e-export)" startDate="${day1} 16:30:00 +0000" endDate="${day1} 17:00:00 +0000">`,
  `  <MetadataEntry key="HKIndoorWorkout" value="0"/>`,
  `  <WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" sum="6" unit="km"/>`,
  `  <WorkoutRoute><FileReference path="/workout-routes/route_fictive.gpx"/></WorkoutRoute>`,
  ` </Workout>`,
  `</HealthData>`,
].join("\n");
const archive = () =>
  makeZip({
    "apple_health_export/export.xml": xml,
    "apple_health_export/export_cda.xml": "<ClinicalDocument/>",
    "apple_health_export/workout-routes/route_fictive.gpx": gpxTrack(start, 61),
  });
const HEALTH_ID = `apple-export:Running:${day1} 16:30:00 +0000`;
const stepDays = async () =>
  (
    await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM health_metrics WHERE kind = 'steps' AND day = ANY($1::date[])`, [
      [day1, day2],
    ])
  ).rows[0]!.n;
const sessions = async () =>
  (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM workouts WHERE health_workout_id = $1`, [HEALTH_ID])).rows[0]!.n;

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
  // Zone protégée : une connexion de moins de 30 minutes.
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
});

test.afterAll(async () => {
  // Ces mesures et cette sortie fictives ne doivent pas compter dans les parcours suivants.
  await pool?.query(`DELETE FROM health_metrics WHERE day = ANY($1::date[])`, [[day1, day2]]).catch(() => {});
  await pool
    ?.query(`UPDATE items SET archived_at = now() WHERE id IN (SELECT item_id FROM workouts WHERE health_workout_id = $1)`, [HEALTH_ID])
    .catch(() => {});
  await pool?.query(`DELETE FROM apple_health_receipts WHERE automation = 'Export de l''app Santé'`).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("une archive qui n'est pas l'export de l'app Santé est refusée avec la raison", async () => {
  await page.goto("/sante/mesures/import");
  const panel = page.getByRole("region", { name: /^Tout l'historique de l'app Santé/ });
  await panel
    .getByLabel("L'archive « export.zip »")
    .setInputFiles({ name: "autre.zip", mimeType: "application/zip", buffer: makeZip({ "a.txt": "a" }) });
  await expect(panel.getByRole("alert")).toContainText("ne contient pas « export.xml »");
});

test("l'export est lu dans le navigateur, vérifié sans rien garder, importé, puis rejoué sans doublon", async () => {
  await page.goto("/sante/mesures/import");
  const panel = page.getByRole("region", { name: /^Tout l'historique de l'app Santé/ });
  await panel.getByLabel("L'archive « export.zip »").setInputFiles({ name: "export.zip", mimeType: "application/zip", buffer: archive() });
  await expect(panel.getByText(/^Export lu : 5 échantillons, du .* Rien n'a encore été envoyé\.$/)).toBeVisible();
  // Deux jours de pas, une séance avec son tracé ; les familles absentes de l'export ne se cochent pas.
  await expect(panel.getByLabel(/^Pas · 2 jours/)).toBeChecked();
  await expect(panel.getByLabel(/^Séances de sport, avec leur tracé · 1 séance, dont 1 avec un tracé/)).toBeChecked();
  await expect(panel.getByLabel(/^Énergie active · rien dans cet export/)).toBeDisabled();
  await expect(panel.getByText(/Non gardé : 1 sorte de mesures que SYLAS ne suit pas \(1 échantillon\)/)).toBeVisible();
  // Jamais une valeur à l'écran avant l'import : des jours, des nombres de mesures.
  await expect(panel.getByText("1 000")).toHaveCount(0);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/sante-import-export-apple.png`, fullPage: true });

  await panel.getByRole("button", { name: "Vérifier sans rien importer" }).click();
  await expect(
    panel.getByText(
      /^Vérification faite, rien n'a été gardé : 2 mesures nouvelles, 0 jour déjà rempli laissé tel quel · 1 séance nouvelle, 0 rapprochée d'une séance déjà là, 0 mise à jour · 1 tracé lu\.$/,
    ),
  ).toBeVisible();
  expect([await stepDays(), await sessions()]).toEqual([0, 0]);

  await panel.getByRole("button", { name: "Importer", exact: true }).click();
  await expect(
    panel.getByText(/^Import terminé : 2 mesures nouvelles, 0 jour déjà rempli laissé tel quel · 1 séance nouvelle/),
  ).toBeVisible();
  expect([await stepDays(), await sessions()]).toEqual([2, 1]);
  const session = (
    await pool.query<{ sport: string; distance_m: number; tracks: number }>(
      `SELECT w.sport, w.distance_m, (SELECT count(*)::int FROM workout_tracks t WHERE t.workout_item_id = w.item_id) AS tracks
         FROM workouts w WHERE w.health_workout_id = $1`,
      [HEALTH_ID],
    )
  ).rows[0]!;
  expect(session).toEqual({ sport: "running", distance_m: 6000, tracks: 1 });

  // Rejoué : les jours sont déjà remplis, la séance est reconnue.
  await panel.getByRole("button", { name: "Importer", exact: true }).click();
  await expect(
    panel.getByText(/^Import terminé : 0 mesure nouvelle, 2 jours déjà remplis laissés tels quels · 0 séance nouvelle/),
  ).toBeVisible();
  expect([await stepDays(), await sessions()]).toEqual([2, 1]);
});
