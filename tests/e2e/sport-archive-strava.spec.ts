import { gzipSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { gpxTrack } from "../support/gpx";
import { makeZip } from "../support/zip";
import { expectNoA11yViolations } from "./a11y";

/**
 * L'archive Strava déposée dans la page (31/12/2026) : le .zip est ouvert dans le navigateur, les activités des
 * sports choisis partent par lots avec leur trace. Archive FICTIVE, fabriquée ici.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const IDS = ["990000000001", "990000000002", "990000000003"];
const start = new Date(Date.now() - 400 * 86_400_000);
start.setUTCHours(6, 12, 0, 0);
const stamp = (d: Date) =>
  `"${d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}, ${d.toLocaleString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "UTC" })}"`;
const next = new Date(start.getTime() + 86_400_000);
const csv = [
  "Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Filename,Elapsed Time,Moving Time,Distance,Elevation Gain,Calories,Weather Temperature",
  `${IDS[0]},${stamp(start)},Footing fictif (e2e-archive),Run,,1800,6.00,activities/${IDS[0]}.gpx.gz,1800,1800,6000,40,350,`,
  `${IDS[1]},${stamp(next)},Tapis fictif (e2e-archive),Run,,1200,3.00,,1200,1200,3000,,200,`,
  `${IDS[2]},${stamp(next)},Sortie vélo fictive (e2e-archive),Ride,,3600,25.00,,3600,3600,25000,,600,`,
].join("\n");
const archive = () =>
  makeZip({
    "export_1/activities.csv": csv,
    [`export_1/activities/${IDS[0]}.gpx.gz`]: gzipSync(Buffer.from(gpxTrack(start, 61))),
    "export_1/media/photo.jpg": "pas lue",
  });
const count = async () =>
  (await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM workouts WHERE strava_activity_id = ANY($1)", [IDS])).rows[0]!.n;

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
});

test.afterAll(async () => {
  // Ces sorties fictives ne doivent pas compter dans les parcours suivants.
  await pool
    ?.query("UPDATE items SET archived_at = now() WHERE id IN (SELECT item_id FROM workouts WHERE strava_activity_id = ANY($1))", [IDS])
    .catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("un fichier qui n'est pas l'archive de Strava est refusé avec la raison", async () => {
  await page.goto("/sport/importer");
  const panel = page.getByRole("region", { name: /^Archive Strava complète/ });
  await panel
    .getByLabel("Archive Strava (.zip)")
    .setInputFiles({ name: "autre.zip", mimeType: "application/zip", buffer: makeZip({ "a.txt": "a" }) });
  await expect(panel.getByRole("alert")).toContainText("ne contient pas « activities.csv »");
  await panel
    .getByLabel("Archive Strava (.zip)")
    .setInputFiles({ name: "texte.zip", mimeType: "application/zip", buffer: Buffer.from("bonjour") });
  await expect(panel.getByRole("alert")).toContainText("n'est pas une archive .zip lisible");
});

test("l'archive : aperçu par sport, import avec la trace, et rien de doublé au second passage", async () => {
  await page.goto("/sport/importer");
  const panel = page.getByRole("region", { name: /^Archive Strava complète/ });
  await panel.getByLabel("Archive Strava (.zip)").setInputFiles({ name: "export_1.zip", mimeType: "application/zip", buffer: archive() });
  // Course à pied et randonnée cochées d'avance : le vélo reste dehors.
  await expect(panel.getByText("2 activités à importer, dont 1 avec une trace · 1 d'un autre sport.")).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/importer-archive-strava.png`, fullPage: true });
  await panel.getByRole("button", { name: "Importer 2 activités" }).click();
  await expect(
    panel.getByText("Import terminé : 2 créées, 0 rapprochée d'une séance déjà là, 0 mise à jour · 1 trace gardée."),
  ).toBeVisible();
  expect(await count()).toBe(2);
  expect(
    (
      await pool.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM workout_tracks WHERE workout_item_id IN (SELECT item_id FROM workouts WHERE strava_activity_id = $1)",
        [IDS[0]],
      )
    ).rows[0]!.n,
  ).toBe(1);

  await panel.getByRole("button", { name: "Importer 2 activités" }).click();
  await expect(panel.getByText(/Import terminé : 0 créée, 0 rapprochée d'une séance déjà là, 2 mises à jour/)).toBeVisible();
  expect(await count()).toBe(2);
});
