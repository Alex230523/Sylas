import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { saveDailyMetrics } from "../../src/domains/health/metrics";
import { saveObservations } from "../../src/domains/health/observations";
import { ingestHealthExport } from "../../src/domains/sport/apple-health";
import { listAudit } from "../../src/lib/audit/audit";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { addDays, localDate, startOfWeek } from "../../src/lib/time";
import { createLocalEvent } from "../../src/domains/calendar/events";
import { autoHabits, checkReadiness } from "../../src/automations/sport-reminders";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_FAKE_AI_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { FakeAnthropicRemote, reply } from "../support/fake-anthropic";
import { FAKE_GARMIN_KEY } from "../support/fake-garmin";
import { createLogger } from "../../src/lib/logger";
import { findDefinition } from "../../src/connectors/registry";
import { runConnectorSync } from "../../src/connectors/runner";
import { getConnector } from "../../src/connectors/store";
import { expectNoA11yViolations } from "./a11y";
import { gpxTrack } from "../support/gpx";
import { createObject } from "../../src/domains/inventory/objects";
import { withTransaction } from "../../src/lib/db";
import { planWindow } from "../../src/domains/sport/ai-advice";
import { cancelPlannedSession, listPlannedSessions, planSession } from "../../src/domains/sport/planning";
import { confirmGoalResult, createGoal, evaluateGoals, removeGoal } from "../../src/domains/sport/goals";
import { removeTrophy } from "../../src/domains/halloffame/trophies";
import { createManualWorkout, lastDoneRoutineId, rotationState } from "../../src/domains/sport/workouts";
import { nextRoutine } from "../../src/domains/sport/rotation";
import { createExercise, setRoutineExercises } from "../../src/domains/sport/plan";
import { saveTrack } from "../../src/domains/sport/treks";
import { saveDetail } from "../../src/domains/sport/workout-detail";
import { createItem } from "../../src/lib/items/items";
import { createTrip, removeTrip } from "../../src/domains/travel/trips";
import { syncCalendarList } from "../../src/domains/calendar/calendars";
import { closeWindow, openAdd, openFrom, openOnly } from "./fenetres";

/**
 * Parcours du lot 5 (sport et journal), dans l'ordre d'une journée d'Alex :
 * les jetons de l'iPhone (Apple Santé, arrivée à la salle) et la rotation
 * A → B ; la nuit envoyée par Apple Santé et la forme du jour (version
 * allégée) ; l'arrivée à la Basic-Fit puis la séance confirmée ; une course
 * d'Apple Santé comptée sur les chaussures par défaut, et un objectif ; les
 * mesures en zone santé ; les habitudes et le journal du soir ; le cockpit ;
 * enfin Strava, jusqu'à sa porte (strava.com n'est pas joignable ici : la
 * page est simulée, et Alex refuse l'accès).
 *
 * Le calcul de la forme du jour et les habitudes cochées seules sont le
 * travail du worker : le test les joue lui-même, avec le vrai code
 * (checkReadiness, autoHabits). Données fictives.
 */
const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
const today = localDate();
const yesterday = addDays(today, -1);

test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const tokens = { sante: "", sport: "" };

/** Date au format de Health Auto Export (« yyyy-MM-dd HH:mm:ss Z »), en UTC. */
function hae(date: Date): string {
  return `${date.toISOString().slice(0, 19).replace("T", " ")} +0000`;
}

/** Ouvre un bloc repliable (<details>) d'après son résumé, s'il est fermé. */
async function openDetails(summary: string) {
  const details = page.locator("details", { has: page.locator("summary", { hasText: summary }) });
  if (!(await details.evaluate((d) => (d as HTMLDetailsElement).open))) await details.locator("summary").click();
  return details;
}

async function createToken(label: string, scope: "sante" | "sport"): Promise<string> {
  await page.goto("/reglages/raccourcis");
  await page.getByLabel("Nom de l'appareil").fill(label);
  await page.getByLabel("Portée").selectOption(scope);
  await page.getByRole("button", { name: "Créer un jeton" }).click();
  const token = (await page.locator("code.token").textContent())!.trim();
  expect(token).toMatch(/^sylas_cap_/);
  await page.getByRole("button", { name: "J'ai copié le jeton" }).click();
  await expect(page.locator("code.token")).toHaveCount(0);
  return token;
}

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

test("plan : jetons de l'iPhone, rotation A → B et une compétence de calisthenics", async () => {
  tokens.sante = await createToken("iPhone e2e (Apple Santé)", "sante");
  tokens.sport = await createToken("iPhone e2e (salle)", "sport");
  await expect(page.getByRole("button", { name: "Révoquer le jeton iPhone e2e (Apple Santé)" })).toBeVisible();
  // « exact » : la page cite aussi les portées dans sa marche à suivre.
  await expect(page.getByText("· Apple Santé (Health Auto Export)", { exact: true })).toBeVisible();
  await expect(page.getByText("· arrivée à la salle", { exact: true })).toBeVisible();

  await page.goto("/sport/plan");
  await expect(page.getByRole("heading", { name: "Plan d'entraînement", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);
  const routines = [
    { name: "A — Poussée", content: "Développé couché 4×8\nDips 3×10", light: "3×8 sans aller à l'échec" },
    { name: "B — Tirage", content: "Tractions 5×5", light: "" },
  ];
  for (const [i, routine] of routines.entries()) {
    const add = await openDetails("Ajouter une séance à la rotation");
    await add.getByLabel("Nom", { exact: true }).fill(routine.name);
    await add.getByLabel("Notes en texte libre (facultatif)").fill(routine.content);
    if (routine.light) await add.getByLabel("Version allégée (facultatif)").fill(routine.light);
    await add.getByRole("button", { name: "Ajouter à la rotation" }).click();
    // La ligne de la rotation (et non le message, identique d'un ajout à l'autre).
    await expect(page.getByText(`${i + 1}. ${routine.name}`)).toBeVisible();
  }
  await expect(page.getByRole("region", { name: /Rotation/ }).getByText("2 séances")).toBeVisible();

  // Aujourd'hui est un jour d'entraînement : la séance est « prévue », et la forme du jour peut l'alléger.
  const weekday = new Intl.DateTimeFormat("fr-BE", { weekday: "long", timeZone: "Europe/Brussels" }).format(new Date());
  const days = page.getByRole("region", { name: /Jours et forme/ });
  await days.getByLabel(weekday.charAt(0).toUpperCase() + weekday.slice(1), { exact: true }).check();
  await expect(days.getByLabel("Proposer une version allégée après une mauvaise nuit")).toBeChecked();
  await days.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Réglages enregistrés." })).toBeVisible();

  const skill = await openDetails("Ajouter une compétence");
  await skill.getByLabel("Compétence", { exact: true }).fill("Front lever");
  await skill.getByLabel("Étapes, de la plus facile à la plus dure (une par ligne)").fill("Tuck\nAdvanced tuck\nStraddle\nFull");
  await skill.getByRole("button", { name: "Ajouter la compétence" }).click();
  await page.getByRole("button", { name: "« Tuck » maîtrisé (Front lever)" }).click();
  await expect(page.getByRole("button", { name: "« Advanced tuck » maîtrisé (Front lever)" })).toBeVisible();
  await expect(page.getByText("1/4")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("le matin : Apple Santé envoie la nuit, la forme du jour propose la version allégée", async () => {
  const baseline = Array.from({ length: 7 }, (_, i) => addDays(today, -(i + 1)));
  const at = (day: string, time: string) => hae(new Date(`${day}T${time}Z`));
  const morning = {
    data: {
      metrics: [
        {
          name: "sleep_analysis",
          units: "hr",
          data: [
            {
              date: at(today, "00:00:00"),
              totalSleep: 5.2,
              core: 3.1,
              deep: 0.7,
              rem: 1.4,
              awake: 0.4,
              inBed: 5.8,
              sleepStart: at(today, "00:10:00"),
              sleepEnd: at(today, "05:30:00"),
              source: "Apple Watch",
            },
          ],
        },
        {
          name: "heart_rate_variability",
          units: "ms",
          data: [...baseline.map((day) => ({ date: at(day, "06:00:00"), qty: 62 })), { date: at(today, "06:00:00"), qty: 41 }],
        },
        {
          name: "resting_heart_rate",
          units: "count/min",
          data: [...baseline.map((day) => ({ date: at(day, "06:00:00"), qty: 52 })), { date: at(today, "06:00:00"), qty: 53 }],
        },
        { name: "weight_body_mass", units: "kg", data: [{ date: at(today, "06:30:00"), qty: 78.4 }] },
        { name: "step_count", units: "count", data: [{ date: at(yesterday, "18:00:00"), qty: 9876 }] },
      ],
    },
  };
  // Le jeton de l'arrivée à la salle n'ouvre pas la porte d'Apple Santé.
  const refused = await page.request.post("/api/capture/sante", { headers: { authorization: `Bearer ${tokens.sport}` }, data: morning });
  expect(refused.status()).toBe(401);
  const sent = await page.request.post("/api/capture/sante", {
    headers: { authorization: `Bearer ${tokens.sante}`, "automation-name": "SYLAS" },
    data: morning,
  });
  expect(sent.status()).toBe(200);
  // 1 nuit, 8 VFC, 8 pouls au repos, 1 pesée, 1 journée de pas.
  expect(await sent.json()).toMatchObject({ ok: true, workouts: { created: 0, updated: 0, merged: 0 }, metrics: 19, ignored: 0 });

  // Travail du worker (réveillé par health.metrics_received) : la forme du jour, sans aucun chiffre gardé hors de la zone santé.
  expect(await checkReadiness(pool, keyring, today, false)).toEqual({ level: "low", notified: true });
  const readiness = (await pool.query(`SELECT level, reasons FROM sport_readiness WHERE day = $1`, [today])).rows[0];
  expect(readiness).toEqual({ level: "low", reasons: ["short_night", "low_hrv"] });
  // La notification ne dit rien de la nuit : la séance, et où regarder.
  const note = (await pool.query(`SELECT title, body FROM notifications WHERE source = 'sport' ORDER BY created_at DESC LIMIT 1`)).rows[0];
  expect(note).toEqual({ title: "Séance du jour : version allégée proposée", body: "A — Poussée : ouvre Sport pour la version allégée." });

  await page.goto("/sport");
  await expect(page.getByRole("heading", { name: "Sport", level: 1 })).toBeVisible();
  const todayPanel = page.getByRole("region", { name: /Aujourd'hui/ });
  await expect(todayPanel.getByText(/Séance prévue : A — Poussée/)).toBeVisible();
  // 30/12/2026 : la séance tient sur une ligne ; la flèche ouvre le détail (silhouette, exercices, version allégée).
  const fold = todayPanel.locator("details.session-fold");
  await expect(fold.locator("summary")).toContainText("version allégée proposée");
  await expect(todayPanel.getByText("Version allégée proposée. 3×8 sans aller à l'échec")).toBeHidden();
  await fold.locator("summary").click();
  await expect(todayPanel.getByText("Version allégée proposée. 3×8 sans aller à l'échec")).toBeVisible();
  await expect(fold.getByRole("link", { name: "Modifier la séance" })).toHaveAttribute("href", "/sport/plan");
  await expect(todayPanel.getByText(/Forme du jour : Forme basse \(nuit courte, récupération en baisse\)/)).toBeVisible();
  await expectNoA11yViolations(page);
});

test("à la salle : l'arrivée prépare la séance A, confirmée d'un clic", async () => {
  const arrival = { lieu: "Basic-Fit Exemple" };
  const wrongDoor = await page.request.post("/api/capture/sport", { headers: { authorization: `Bearer ${tokens.sante}` }, data: arrival });
  expect(wrongDoor.status()).toBe(401);
  const arrived = await page.request.post("/api/capture/sport", { headers: { authorization: `Bearer ${tokens.sport}` }, data: arrival });
  expect(arrived.status()).toBe(201);
  expect((await arrived.json()).message).toBe("Séance A — Poussée. Bonne séance ! Version allégée proposée (voir SYLAS).");
  // La zone d'arrivée se déclenche parfois deux fois : la même visite.
  const twice = await page.request.post("/api/capture/sport", { headers: { authorization: `Bearer ${tokens.sport}` }, data: arrival });
  expect(twice.status()).toBe(200);
  expect((await twice.json()).message).toBe("Arrivée déjà notée. Séance A — Poussée.");

  await page.goto("/sport");
  const todayPanel = page.getByRole("region", { name: /Aujourd'hui/ });
  // Une question, deux boutons ; la durée se corrige dans un volet replié (30/12/2026).
  await expect(todayPanel.getByText(/Basic-Fit Exemple, aujourd'hui à .+ — séance A — Poussée \?/)).toBeVisible();
  await expect(todayPanel.getByText(/Un seul passage reçu : pas de durée estimée\./)).toBeVisible();
  await expectNoA11yViolations(page);
  await todayPanel.getByText("Corriger la durée").click();
  await todayPanel.getByLabel("Durée (min)").fill("50");
  await todayPanel.getByRole("button", { name: /^Oui, faite : arrivée de/ }).click();
  await expect(todayPanel.getByText(/Séance du jour faite : A — Poussée\. ✓/)).toBeVisible();
  await expect(page.getByRole("region", { name: /Cette semaine/ }).getByRole("link", { name: "Séance A — Poussée" })).toBeVisible();
  const done = (await pool.query(`SELECT status, source, duration_seconds, place FROM workouts WHERE source = 'basic_fit'`)).rows;
  expect(done).toEqual([{ status: "done", source: "basic_fit", duration_seconds: 3000, place: "Basic-Fit Exemple" }]);
});

test("une course d'Apple Santé sur les chaussures par défaut, corrigée, et un objectif de distance", async () => {
  await page.goto("/sport/materiel");
  await expect(page.getByRole("heading", { name: "Matériel", level: 1 })).toBeVisible();
  const add = await openOnly(page, "Ajouter du matériel");
  await add.getByLabel("Sorte").selectOption("shoes");
  await add.getByLabel("Nom", { exact: true }).fill("Chaussures de course fictives");
  await add.getByLabel("Kilomètres déjà faits").fill("120");
  await add.getByRole("button", { name: "Ajouter le matériel" }).click();
  const shoes = page.getByRole("region", { name: /Chaussures de course fictives/ });
  await expect(shoes.locator(".big")).toContainText("120 km");
  await expectNoA11yViolations(page);

  const start = new Date(`${yesterday}T07:00:00Z`);
  const run = await page.request.post("/api/capture/sante", {
    headers: { authorization: `Bearer ${tokens.sante}` },
    data: {
      data: {
        workouts: [
          {
            id: "E2E-RUN-1",
            name: "Outdoor Run",
            start: hae(start),
            end: hae(new Date(start.getTime() + 45 * 60_000)),
            duration: 45 * 60,
            distance: { qty: 8.2, units: "km" },
            activeEnergyBurned: { qty: 520, units: "kcal" },
            heartRate: { avg: { qty: 152, units: "count/min" }, max: { qty: 176, units: "count/min" } },
            location: "Outdoor",
          },
        ],
      },
    },
  });
  expect(run.status()).toBe(200);
  expect((await run.json()).workouts).toEqual({ created: 1, updated: 0, merged: 0, duplicates: 0 });

  await page.goto("/sport/seances");
  await expect(page.getByRole("heading", { name: "Séances", level: 1 })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Apple Santé · Course à pied" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("link", { name: "Course à pied · 8,2 km" }).click();
  await expect(page.getByRole("heading", { name: "Course à pied · 8,2 km", level: 1 })).toBeVisible();
  await expect(page.getByText("152 bpm en moyenne, 176 au plus")).toBeVisible();
  const fix = page.getByRole("region", { name: /Corriger/ });
  // Les chaussures par défaut reçoivent les courses.
  await expect(fix.getByLabel("Matériel")).toHaveValue(/.+/);
  await fix.getByLabel("Ressenti").selectOption({ label: "Bonne" });
  await fix.getByLabel("Notes").fill("Jambes fraîches, tempo final.");
  await fix.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Séance enregistrée." })).toBeVisible();
  await expect(page.getByText("Jambes fraîches, tempo final.").first()).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/sport/materiel");
  await expect(shoes.locator(".big")).toContainText("128 km");
  await expect(shoes.locator(".big")).toContainText("1 séance");
  const maintenance = await openDetails("Suivre un entretien de Chaussures de course fictives");
  await maintenance.getByLabel("Entretien").fill("Changer les lacets");
  await maintenance.getByLabel("Tous les (km)").fill("500");
  await maintenance.getByRole("button", { name: "Suivre cet entretien" }).click();
  await expect(shoes.getByText("À JOUR")).toBeVisible();
  await expect(shoes.getByRole("button", { name: "C'est fait : Changer les lacets (Chaussures de course fictives)" })).toBeVisible();

  await page.goto("/sport/progres");
  await expect(page.getByRole("heading", { name: "Progrès", level: 1 })).toBeVisible();
  const goal = await openDetails("Ajouter un objectif");
  await goal.getByLabel("Objectif", { exact: true }).fill("100 km de course");
  await goal.getByLabel("Sport").selectOption("running");
  await goal.getByLabel("Cible").fill("100");
  await goal.getByLabel("Du", { exact: true }).fill(addDays(today, -7));
  await goal.getByRole("button", { name: "Ajouter l'objectif" }).click();
  const goals = page.getByRole("region", { name: /^Objectifs/ });
  await expect(goals.getByRole("link", { name: "100 km de course" })).toBeVisible();
  await expect(goals.getByRole("img", { name: "8 % atteint" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("Treks : deux étapes envoyées avec leur route, reliées en un trek d'une nuit", async () => {
  // Deux jours de marche fictifs dans les Ardennes, loin de la semaine en cours (ils ne touchent pas aux autres écrans).
  const route = (lat: number, lon: number) =>
    Array.from({ length: 40 }, (_, i) => ({ latitude: lat + i * 0.0015, longitude: lon + (i % 6) * 0.0006, altitude: 300 + i * 3 }));
  const stage = (id: string, day: string, lat: number, lon: number) => ({
    id,
    name: "Hiking",
    start: `${day} 08:00:00 +0000`,
    end: `${day} 14:30:00 +0000`,
    duration: 6.5 * 3600,
    distance: { qty: 19.4, units: "km" },
    elevationUp: { qty: 640, units: "m" },
    activeEnergyBurned: { qty: 1350, units: "kcal" },
    temperature: { qty: 16, units: "degC" },
    location: "Outdoor",
    route: route(lat, lon),
  });
  const sent = await page.request.post("/api/capture/sante", {
    headers: { authorization: `Bearer ${tokens.sante}` },
    data: { data: { workouts: [stage("E2E-HIKE-1", "2025-05-03", 50.05, 5.55), stage("E2E-HIKE-2", "2025-05-04", 50.11, 5.58)] } },
  });
  expect(sent.status()).toBe(200);

  await page.goto("/sport/treks");
  await expect(page.getByRole("heading", { name: "Treks", level: 1 })).toBeVisible();
  const totals = page.getByRole("definition").filter({ hasText: "38,8 km" });
  await expect(totals).toBeVisible();
  const list = page.getByRole("region", { name: /Tous les treks/ });
  await expect(list.getByRole("listitem").filter({ hasText: "3 mai 2025" })).toBeVisible();
  await expectNoA11yViolations(page);
  // Refonte du 30/12/2026 : la moyenne par jour de marche, l'import d'un tracé, et une année à la fois.
  await expect(totals).toContainText("19,4 km par jour");
  await expect(page.getByRole("link", { name: "Importer un tracé" })).toHaveAttribute("href", "/sport/importer");
  await page.goto("/sport/treks?annee=2025");
  await expect(page.getByRole("definition").filter({ hasText: "38,8 km" })).toBeVisible();
  await page.goto("/sport/treks?annee=1999");
  await expect(page.getByRole("region", { name: /Tous les treks/ })).toBeVisible();
  await page.goto("/sport/treks");
  // Un trek à venir est un voyage marqué « trek » : Sport montre sa préparation et sa liste de sac (31/12/2026).
  const soon = page.getByRole("region", { name: /^Prochain trek/ });
  await expect(soon.getByText(/Aucun trek à venir/)).toBeVisible();
  const trekTrip = await createTrip(
    pool,
    {
      title: "GR fictif e2e",
      destination: "Massif Exemple",
      startsOn: addDays(localDate(), 20),
      endsOn: addDays(localDate(), 23),
      checklist: true,
      trek: true,
    },
    "owner",
  );
  try {
    await page.reload();
    await expect(soon.getByText("GR fictif e2e")).toBeVisible();
    await expect(soon.getByText("dans 20 jours")).toBeVisible();
    await expect(soon.getByText("0 sur 14")).toBeVisible();
    await expect(soon.getByText("0 sur 8")).toBeVisible();
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/sport-prochain-trek.png` });
    await soon.getByRole("link", { name: "Voir la préparation dans Voyages" }).click();
    await expect(page.getByRole("heading", { name: "GR fictif e2e", level: 1 })).toBeVisible();
    await expect(page.getByRole("region", { name: /^Checklist/ }).getByText(/^Sac : frontale/)).toBeVisible();
    await expect(page.getByText("Trek", { exact: true })).toBeVisible();
    const edit = await openFrom(page, page.getByRole("button", { name: "Modifier le voyage" }));
    await expect(edit.getByRole("checkbox", { name: /C'est un trek/ })).toBeChecked();
    await closeWindow(page);
    await page.goto("/sport/treks");
  } finally {
    await removeTrip(pool, trekTrip, "owner");
  }

  await list
    .getByRole("button", { name: /^Détails/ })
    .last()
    .click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("16 °C")).toBeVisible();
  await sheet.getByRole("button", { name: /^Relier à/ }).click();
  await expect(sheet).toHaveCount(0);
  const trek = list.getByRole("listitem").filter({ hasText: "2 jours · 1 nuit" });
  await expect(trek).toBeVisible();
  await expect(trek.getByText("nuit", { exact: true })).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: /^1$/ }).first()).toBeVisible();
  await expectNoA11yViolations(page);

  await trek.getByRole("button", { name: /^Détails/ }).click();
  await expect(sheet.getByRole("table")).toBeVisible();
  await expect(sheet.getByLabel("Nom du trek")).toHaveValue("Trek du 3 au 4 mai 2025");
  await sheet.getByLabel("Nom du trek").fill("Crêtes fictives des Ardennes");
  await sheet.getByRole("button", { name: "Enregistrer" }).click();
  await expect(sheet.getByRole("status").filter({ hasText: "Trek enregistré." })).toBeVisible();
  await expectNoA11yViolations(page);
  await sheet.getByRole("button", { name: "Fermer" }).click();
  await expect(list.getByText("Crêtes fictives des Ardennes", { exact: true })).toBeVisible();
});

test("Santé › Mesures : zone protégée, mesures déchiffrées, ouverture notée à l'audit", async () => {
  // Socle des mesures (ADR 0058) : une pesée avec sa composition et une prise de tension, fictives.
  const measuredAt = new Date(Date.now() - 2 * 3_600_000);
  await saveObservations(
    pool,
    keyring,
    [
      { kind: "body_fat_pct", measuredAt, utcOffsetMinutes: 60, value: 18.4, origin: "Balance Exemple" },
      { kind: "lean_mass", measuredAt, utcOffsetMinutes: 60, value: 59.1, origin: "Balance Exemple" },
      { kind: "blood_pressure", measuredAt, utcOffsetMinutes: 60, value: { systolic: 124, diastolic: 79 }, origin: null },
    ],
    "apple_health",
  );
  // ADR 0062 : la fréquence cardiaque d'hier (le plus bas, la moyenne, le plus haut), fictive.
  await saveDailyMetrics(pool, keyring, [{ kind: "heart_rate", day: yesterday, value: { min: 48, avg: 67, max: 142, samples: 24 } }]);
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await page.goto("/sante/mesures");
  await expect(page.getByRole("heading", { name: "Reconfirmer ton identité" })).toBeVisible();
  await expect(page.getByText("78,4 kg")).toHaveCount(0);
  await expect(page.getByText("124/79 mmHg")).toHaveCount(0);

  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Mesures", level: 1 })).toBeVisible();
  await expect(page.getByText("Forme basse : nuit courte, récupération en baisse")).toBeVisible();
  await expect(page.getByRole("region", { name: /Poids/ }).getByText("78,4 kg")).toBeVisible();
  const table = page.getByRole("table", { name: "Mesures des 30 derniers jours" });
  await expect(table.getByRole("cell", { name: /^5 h 12/ })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Fréquence cardiaque" })).toBeVisible();
  await expect(table.getByRole("cell", { name: /^48 – 142 bpm\s*moyenne 67/ })).toBeVisible();
  await expect(
    page.getByRole("img", { name: /^Fréquence cardiaque, moyenne du jour, du .* : 1 jour mesuré.*dernière valeur 67 bpm/ }),
  ).toBeVisible();
  await expect(table.getByRole("cell", { name: "41 ms" })).toBeVisible();
  // Les courbes : une par mesure, résumée pour un lecteur d'écran, avec ses valeurs en tableau.
  const curves = page.getByRole("region", { name: "Évolution" });
  await expect(curves.getByRole("img", { name: /^Sommeil, du .* : \d+ jours? mesurés?, de .* moyenne/ })).toBeVisible();
  await expect(curves.getByRole("img", { name: /^Poids, sur un an.*dernière valeur 78,4 kg/ })).toBeVisible();
  // Les pas reçus d'Apple Santé ont leur courbe ; sans assez de jours de chaque côté, aucune comparaison n'est affichée.
  await expect(curves.getByRole("img", { name: /^Pas, du .* : 1 jour mesuré/ })).toBeVisible();
  await expect(curves.getByText(/Pas \(jours complets\)/)).toHaveCount(0);
  // Le sommaire mène à chaque section de la page.
  const sections = page.getByRole("navigation", { name: "Sections de la page" });
  await expect(sections.getByRole("link")).toHaveCount(8);
  // ADR 0064 : séances et récupération. Trop peu de jours : la page le dit, et dit d'où viennent les séances.
  const recovery = page.getByRole("region", { name: /^Séances et récupération/ });
  await expect(recovery.getByText(/Strava n'est jamais lu ici/)).toBeVisible();
  await expect(recovery.getByText(/Pas encore assez de jours : il en faut 5 mesurés après une séance et 5 sans/)).toBeVisible();
  await expect(recovery.getByText(/après une séance :/)).toHaveCount(0);
  await sections.getByRole("link", { name: "Tuiles d'Aujourd'hui" }).click();
  await expect(page).toHaveURL(/#t-tuiles$/);
  await expect(page.getByRole("heading", { name: /^Tuiles d'Aujourd'hui/ })).toBeInViewport();
  await curves.getByText("Voir les valeurs").first().click();
  await expect(curves.getByRole("table", { name: "Sommeil" }).getByRole("cell", { name: /^5 h 12/ })).toBeVisible();
  await curves.getByRole("link", { name: "90 jours" }).click();
  await page.waitForURL(/periode=90/);
  // La moyenne glissante n'est tracée qu'avec 4 mesures dans une fenêtre de 7 jours : la VFC en a 8, les pas un seul jour.
  await expect(
    curves.getByRole("img", { name: /^Variabilité cardiaque \(VFC\).*Trait fin : moyenne glissante sur 7 jours\.$/ }),
  ).toBeVisible();
  await expect(curves.getByRole("img", { name: /^Pas, du .*moyenne glissante/ })).toHaveCount(0);
  await expect(curves.getByRole("link", { name: "90 jours" })).toHaveAttribute("aria-current", "page");
  // Tout l'historique : depuis le premier jour mesuré, sans comparaison (rien avant).
  await curves.getByRole("link", { name: "Tout" }).click();
  await page.waitForURL(/periode=tout/);
  await expect(
    curves.getByText(/^Courbes sur tout l'historique \(depuis le .*Sans période d'avant, aucune comparaison n'est faite\./),
  ).toBeVisible();
  await expect(curves.getByText(/face à la période d'avant/)).toHaveCount(0);
  // Deux dates choisies : hier seulement ; des dates inversées retombent sur 30 jours.
  const dates = curves.getByRole("form", { name: "Choisir deux dates" });
  await dates.getByLabel("Du").fill(yesterday);
  await dates.getByLabel("Au").fill(yesterday);
  await dates.getByRole("button", { name: "Afficher" }).click();
  await page.waitForURL(new RegExp(`du=${yesterday}&au=${yesterday}`));
  await expect(curves.getByText(/^Courbes du .* au /)).toBeVisible();
  await expect(curves.getByRole("img", { name: /^Pas, du .* : 1 jour mesuré/ })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.goto(`/sante/mesures?du=${today}&au=${yesterday}`);
  await expect(curves.getByRole("link", { name: "30 jours" })).toHaveAttribute("aria-current", "page");

  // Composition et tension : valeurs à leur heure, nature dite, provenance inconnue dite inconnue, rien par membre.
  const composition = page.getByRole("region", { name: "Composition corporelle" });
  await expect(composition.getByText(/18,4 % · /)).toBeVisible();
  await expect(composition.getByText("(estimation)").first()).toBeVisible();
  await expect(composition.getByText(/Répartition par membre \(bras, jambes, tronc\) : aucune valeur reçue/)).toBeVisible();
  const pressures = page.getByRole("table", { name: /^Prises de tension/ });
  await expect(pressures.getByRole("cell", { name: "124/79 mmHg" })).toBeVisible();
  await expect(pressures.getByRole("cell", { name: "Apple Santé · appareil non précisé" })).toBeVisible();
  await expectNoA11yViolations(page);
  // Retirer une observation : elle disparaît de la page.
  const history = page.getByRole("region", { name: "Observations à leur heure" }).first();
  page.once("dialog", (dialog) => void dialog.accept());
  await history.getByRole("button", { name: /Retirer l'observation « Tension »/ }).click();
  await expect(page.getByText("124/79 mmHg")).toHaveCount(0);
  await expect(composition.getByText(/18,4 % · /)).toBeVisible();
  // Saisie à la main : un tour de taille, puis une valeur impossible refusée avec son unité.
  // La saisie s'ouvre dans une fenêtre depuis « + Ajouter » ; réussie, elle se ferme et la page dit « Mesure enregistrée. ».
  let entry = await openAdd(page, "Une mesure");
  await entry.getByLabel("Mesure").selectOption("waist");
  await entry.getByLabel("Valeur (cm)").fill("82,5");
  await entry.getByRole("button", { name: "Enregistrer la mesure" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Mesure enregistrée." })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(history.getByRole("cell", { name: "82,5 cm" })).toBeVisible();
  await expect(history.getByRole("cell", { name: "Saisie", exact: true })).toBeVisible();
  entry = await openAdd(page, "Une mesure");
  await entry.getByLabel("Mesure").selectOption("waist");
  await entry.getByLabel("Valeur (cm)").fill("8250");
  await entry.getByRole("button", { name: "Enregistrer la mesure" }).click();
  // Refusée : la fenêtre reste ouverte avec l'erreur, rien n'est perdu.
  await expect(entry.getByRole("alert")).toContainText("vérifie l'unité");
  await closeWindow(page);
  // ADR 0060 : nuits et air de la chambre — coupé par défaut, activé avec un capteur historisé, puis coupé.
  await pool.query(
    `INSERT INTO home_sensor_tracking (entity_id, device_class, unit, name, room)
     VALUES ('sensor.chambre_fictive_temperature', 'temperature', '°C', 'Température chambre fictive', 'Chambre')`,
  );
  await page.reload();
  const nights = page.getByRole("region", { name: "Nuits et air de la chambre" }).first();
  await expect(nights.getByText("coupé", { exact: true })).toBeVisible();
  await expect(nights.getByRole("table")).toHaveCount(0);
  const nightsWindow = await openFrom(page, nights.getByRole("button", { name: /^Régler/ }));
  await nightsWindow.getByLabel(/Température chambre fictive/).check();
  await nightsWindow.getByRole("button", { name: "Activer le rapprochement" }).click();
  await expect(nights.getByText("activé", { exact: true })).toBeVisible();
  // Aucun relevé fictif cette nuit-là : la page le dit, elle n'invente rien.
  await expect(nights.getByText(/nuits? rapprochées? sur/)).toBeVisible();
  await expectNoA11yViolations(page);
  // ADR 0063 : avec une seule nuit relevée (fictive), pas de coupure en deux moitiés, et la page dit pourquoi.
  await expect(nights.getByRole("group", { name: "Deux moitiés de nuits, par capteur" })).toHaveCount(0);
  await pool.query(
    `INSERT INTO home_sensor_readings (entity_id, measured_at, value)
     SELECT 'sensor.chambre_fictive_temperature', t, 18.5
       FROM generate_series($1::timestamptz, $2::timestamptz, interval '5 minutes') AS t`,
    [new Date(`${today}T00:10:00Z`), new Date(`${today}T05:30:00Z`)],
  );
  await page.reload();
  await expect(nights.getByRole("table").getByRole("cell", { name: /^18,5/ })).toBeVisible();
  const halves = nights.getByRole("group", { name: "Deux moitiés de nuits, par capteur" });
  await expect(halves.getByText(/Pas encore assez de nuits pour les couper en deux : il en faut 7 de chaque côté/)).toBeVisible();
  await expect(halves.getByText(/moitié basse/)).toHaveCount(0);
  await expectNoA11yViolations(page);
  await pool.query(`DELETE FROM home_sensor_readings WHERE entity_id = 'sensor.chambre_fictive_temperature'`);
  const nightsOff = await openFrom(page, nights.getByRole("button", { name: /^Régler/ }));
  await nightsOff.getByRole("button", { name: "Couper le rapprochement" }).click();
  await expect(nights.getByText("coupé", { exact: true })).toBeVisible();
  await pool.query(`DELETE FROM home_sensor_tracking WHERE entity_id = 'sensor.chambre_fictive_temperature'`);
  await pool.query(`UPDATE health_sleep_environment SET entity_ids = '{}'`);

  // Un envoi avec une mesure inconnue : son nom et la raison, dans la zone santé seulement.
  await ingestHealthExport(pool, keyring, {
    data: { metrics: [{ name: "mesure_fictive", units: "count", data: [{ date: hae(new Date()), qty: 3 }] }] },
  });
  await curves.getByRole("link", { name: "1 an" }).click();
  await page.waitForURL(/periode=365/);
  await expect(page.getByRole("region", { name: "Non gardé au dernier envoi" })).toContainText(
    "« mesure fictive » : mesure que SYLAS ne suit pas (1)",
  );
  await page.goto("/reglages/sport");
  await expect(page.getByText(/Le dernier envoi n'a pas tout gardé \(1\)/)).toBeVisible();
  await expect(page.getByText("mesure fictive")).toHaveCount(0);
  // L'envoi fictif de ce test est retiré : les tests suivants comptent les envois.
  await pool.query(`DELETE FROM apple_health_receipts WHERE id = (SELECT max(id) FROM apple_health_receipts)`);
  await page.goto("/sante/mesures?periode=365");
  await expectNoA11yViolations(page);

  // Par membre : une valeur fictive du bras gauche ; le tableau la montre, les autres cases restent vides.
  await saveObservations(
    pool,
    keyring,
    [
      {
        kind: "lean_mass",
        segment: "left_arm",
        measuredAt: new Date(Date.now() - 3_600_000),
        utcOffsetMinutes: 60,
        value: 3.4,
        origin: "Balance Exemple",
      },
    ],
    "file",
  );
  await page.reload();
  const limbs = page.getByRole("table", { name: "Dernière valeur de chaque mesure, par membre" });
  await expect(limbs.getByRole("row", { name: /^Bras gauche/ }).getByRole("cell", { name: /^3,4 kg/ })).toBeVisible();
  await expect(limbs.getByRole("row", { name: /^Bras droit/ }).getByRole("cell", { name: "—" })).toBeVisible();
  await expect(composition.getByText(/aucune valeur reçue/)).toHaveCount(0);
  // La silhouette redit les valeurs dans sa description ; la saisie à la main propose le membre pour une mesure qui en a.
  await expect(
    composition.getByRole("img", { name: /^Masse maigre, par membre : bras droit pas de valeur, tronc pas de valeur, bras gauche 3,4 kg/ }),
  ).toBeVisible();
  entry = await openAdd(page, "Une mesure");
  await expect(entry.getByLabel("Partie du corps")).toHaveCount(0);
  await entry.getByLabel("Mesure").selectOption({ label: "Masse maigre" });
  await expect(entry.getByLabel("Partie du corps")).toHaveValue("");
  await entry.getByLabel("Mesure").selectOption({ label: "Poids" });
  // Fenêtre ouverte : elle passe aussi le contrôle d'accessibilité.
  await expectNoA11yViolations(page);
  await closeWindow(page);
  await pool.query(`DELETE FROM health_observations WHERE segment = 'left_arm'`);
  await page.reload();

  // Tuiles d'Aujourd'hui : Alex remplace la VO2 max par la graisse corporelle ; à six, les autres cases se grisent.
  const tilesPanel = page.getByRole("region", { name: /^Tuiles d'Aujourd'hui/ });
  const tilesForm = await openFrom(page, tilesPanel.getByRole("button", { name: "Choisir les tuiles" }));
  await expect(tilesForm.getByRole("checkbox", { checked: true })).toHaveCount(6);
  await expect(tilesForm.getByLabel("Graisse corporelle")).toBeDisabled();
  await tilesForm.getByLabel("VO2 max").uncheck();
  await tilesForm.getByLabel("Graisse corporelle").check();
  await tilesForm.getByRole("button", { name: "Enregistrer les tuiles" }).click();
  await expect(tilesPanel.getByText("Tuiles d'Aujourd'hui enregistrées.")).toBeVisible();
  await expect(tilesPanel.getByText("Graisse corporelle")).toBeVisible();
  await page.goto("/?moment=journee");
  const homeTiles = page.getByRole("list", { name: "Santé générale" }).getByRole("listitem");
  await expect(homeTiles).toHaveCount(6);
  await expect(homeTiles.filter({ hasText: "Graisse corporelle" }).locator(".health-value")).toHaveText("18,4 %");
  await expect(homeTiles.filter({ hasText: "VO2 max" })).toHaveCount(0);
  // Les six d'origine sont remises : les tests suivants lisent la grille par défaut.
  await pool.query(`UPDATE health_today_tiles SET kinds = DEFAULT`);
  await page.goto("/sante/mesures");
  await expect(page.getByRole("heading", { name: "Mesures", level: 1 })).toBeVisible();

  // En base, rien de lisible ; à l'audit, l'ouverture sans aucune valeur.
  const stored = (await pool.query<{ value_encrypted: string }>(`SELECT value_encrypted FROM health_metrics`)).rows;
  // Les 19 valeurs de l'envoi du matin et la fréquence cardiaque d'hier.
  expect(stored.length).toBe(20);
  expect(stored.every((r) => r.value_encrypted.startsWith("v1.") && !/asleep|\{/.test(r.value_encrypted))).toBe(true);
  const viewed = (await listAudit(pool, { limit: 20 })).find((a) => a.action === "health.record_viewed");
  expect(viewed?.details).toEqual({ page: "mesures" });
});

test("Santé › Rapport de suivi : zone protégée, mesures de la période, fichier rendu après reconfirmation seulement", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await page.goto("/sante/mesures/rapport");
  await expect(page.getByRole("heading", { name: "Reconfirmer ton identité" })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  const refused = await page.request.get("/api/medical/report?periode=semaine&format=csv");
  expect(refused.status()).toBe(403);
  expect(await refused.text()).not.toContain("Sommeil");

  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Rapport de suivi", level: 1 })).toBeVisible();
  const table = page.getByRole("table", { name: /^Par mesure/ });
  await expect(table.getByRole("rowheader", { name: /^Sommeil/ })).toBeVisible();
  await expect(table.getByRole("rowheader", { name: /^Graisse corporelle.*estimation/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "À vérifier" }).first()).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("navigation", { name: "Période du rapport" }).getByRole("link", { name: "30 jours" }).click();
  await page.waitForURL(/periode=mois/);
  await expect(page.getByRole("navigation", { name: "Période du rapport" }).getByRole("link", { name: "30 jours" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1280, height: 720 });

  const file = await page.request.get("/api/medical/report?periode=mois&format=csv");
  expect(file.status()).toBe(200);
  expect(file.headers()["cache-control"]).toBe("no-store");
  expect(file.headers()["content-type"]).toContain("text/csv");
  expect(await file.text()).toContain("Mesure;Unité;Nature;Valeur");
  expect((await page.request.get("/api/medical/report?periode=annee&format=csv")).status()).toBe(400);
  // À l'audit : la période et le format, jamais une valeur.
  const exported = (await listAudit(pool, { limit: 20 })).find((a) => a.action === "health.report_exported");
  expect(exported?.details).toEqual({ period: "mois", format: "csv" });
});

test("habitudes et journal du soir : une habitude cochée seule, l'humeur et le texte chiffrés", async () => {
  await page.goto("/journal/habitudes");
  await expect(page.getByRole("heading", { name: "Habitudes", level: 1 })).toBeVisible();
  let add = await openOnly(page, "Ajouter une habitude");
  await add.getByLabel("Habitude", { exact: true }).fill("Lire 10 pages");
  await add.getByRole("button", { name: "Ajouter l'habitude" }).click();
  await expect(page.getByRole("region", { name: /Lire 10 pages/ })).toBeVisible();
  add = await openOnly(page, "Ajouter une habitude");
  await add.getByLabel("Habitude", { exact: true }).fill("Bouger 30 minutes");
  await add.getByLabel("Cochée seule").selectOption({ label: "Après une séance de sport" });
  await add.getByLabel("Au moins (min)").fill("30");
  await add.getByRole("button", { name: "Ajouter l'habitude" }).click();
  const move = page.getByRole("region", { name: /Bouger 30 minutes/ });
  await expect(move.getByText(/cochée seule après une séance/i)).toBeVisible();
  // Le formulaire repart de zéro : plus de règle affichée.
  add = await openOnly(page, "Ajouter une habitude");
  await expect(add.getByLabel("Cochée seule")).toHaveValue("");
  await expectNoA11yViolations(page);
  await closeWindow(page);

  // Travail du worker (22 h, ou à la réception d'une séance) : la séance du jour coche « Bouger 30 minutes ».
  expect(await autoHabits(pool, keyring, today, "automation:habitudes-automatiques", false)).toBeGreaterThanOrEqual(1);

  await page.goto("/journal");
  await expect(page.getByRole("heading", { name: "Journal", level: 1 })).toBeVisible();
  const habits = page.getByRole("region", { name: /Habitudes/ });
  await expect(habits.getByRole("button", { name: "Décocher Bouger 30 minutes" })).toHaveAttribute("aria-pressed", "true");
  // D'autres habitudes (celles d'Alex, semées par la migration 0049) peuvent aussi s'être cochées seules : on lit la ligne.
  await expect(
    habits
      .getByRole("listitem")
      .filter({ hasText: "Bouger 30 minutes" })
      .getByText(/cochée seule/),
  ).toBeVisible();
  await habits.getByRole("button", { name: "Cocher Lire 10 pages" }).click();
  await expect(habits.getByRole("button", { name: "Décocher Lire 10 pages" })).toBeVisible();
  const day = page.getByRole("region", { name: /La journée/ });
  await expect(day.getByText("Séance A — Poussée")).toBeVisible();
  await expect(day.getByText("Basic-Fit Exemple")).toBeVisible();
  await expectNoA11yViolations(page);

  const evening = page.getByRole("region", { name: /Ce soir/ });
  await evening.getByRole("button", { name: "Bonne", exact: true }).click();
  await evening.getByLabel("Ta journée, en quelques mots").fill("Séance A allégée malgré la nuit courte ; dix pages lues.");
  await evening.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Journal enregistré." })).toBeVisible();
  const entry = (
    await pool.query<{ mood: number; text_encrypted: string; facts_encrypted: string | null }>(
      `SELECT mood, text_encrypted, facts_encrypted FROM journal_entries WHERE day = $1`,
      [today],
    )
  ).rows[0]!;
  expect(entry.mood).toBe(4);
  expect(entry.text_encrypted.startsWith("v1.")).toBe(true);
  expect(entry.text_encrypted).not.toContain("allégée");
  // La journée est photographiée à la première écriture, chiffrée elle aussi.
  expect(entry.facts_encrypted?.startsWith("v1.")).toBe(true);

  await page.reload();
  await expect(evening.getByLabel("Ta journée, en quelques mots")).toHaveValue("Séance A allégée malgré la nuit courte ; dix pages lues.");
  await expect(evening.getByRole("button", { name: "Bonne", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("list", { name: "Humeur des 30 derniers jours" }).getByRole("link", { name: /: 4 \(Bonne\)$/ }),
  ).toBeVisible();
  await expectNoA11yViolations(page);
});

test("Santé › Appareils : zone protégée, une fiche notée, reliée à ce qui est reçu, mesures effacées, fiche retirée", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await page.goto("/sante/appareils");
  await expect(page.getByRole("heading", { name: "Reconfirmer ton identité" })).toBeVisible();
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Appareils de santé", level: 1 })).toBeVisible();

  // Fiches de compatibilité : ce que disent les marques, daté et sourcé, jamais présenté comme un essai.
  const compat = page.getByRole("region", { name: /^Avant d'acheter/ });
  await expect(compat.getByText(/Ce ne sont pas des essais/)).toBeVisible();
  await expect(compat.getByRole("link", { name: "Renpho Health sur l'App Store" })).toHaveAttribute("rel", /noopener/);

  const inventoryObject = await createObject(pool, { name: "Tensiomètre fictif de l'inventaire", category: "electronique" }, "owner");
  // Une fiche est une note : sans mesure reçue sous son nom, elle ne se dit pas branchée.
  const add = await openFrom(page, page.getByRole("button", { name: "+ Noter un appareil" }));
  await add.getByLabel("Nom que tu lui donnes").fill("Tensiomètre du salon");
  await add.getByLabel("Sorte d'appareil").selectOption("blood_pressure");
  await add.getByLabel("Par où ses mesures arrivent").selectOption("apple_health");
  await add.getByRole("button", { name: "Noter cet appareil" }).click();
  const mine = page.getByRole("region", { name: "Mes appareils" });
  await expect(mine.getByText("Tensiomètre du salon").first()).toBeVisible();
  await expect(mine.getByText("Noté, aucune mesure reçue")).toBeVisible();

  // Deux prises fictives arrivent sous le nom que la source donne à l'appareil.
  await saveObservations(
    pool,
    keyring,
    [
      {
        kind: "blood_pressure",
        measuredAt: new Date(Date.now() - 3_600_000),
        utcOffsetMinutes: 60,
        value: { systolic: 122, diastolic: 78 },
        origin: "Tensiomètre Fictif",
      },
      {
        kind: "blood_pressure",
        measuredAt: new Date(Date.now() - 7_200_000),
        utcOffsetMinutes: 60,
        value: { systolic: 126, diastolic: 81 },
        origin: "Tensiomètre Fictif",
      },
    ],
    "apple_health",
  );
  await page.reload();
  const received = page.getByRole("region", { name: "Ce qui est reçu, par provenance" });
  await expect(received.getByText("Apple Santé · Tensiomètre Fictif")).toBeVisible();
  // Jamais une valeur sur cette page : seulement des sortes, des nombres et des dates.
  await expect(page.getByText("122/78")).toHaveCount(0);
  await mine.getByRole("button", { name: /^Modifier/ }).click();
  await mine.getByLabel("Nom dans les mesures reçues").selectOption("Tensiomètre Fictif");
  // ADR 0065 : la fiche peut faire foi pour une mesure (ici fictive) ; pas de case pour la tension, lue prise par prise.
  const rules = mine.getByRole("group", { name: /^Fait foi pour/ });
  await expect(rules.getByLabel("Tension", { exact: true })).toHaveCount(0);
  await rules.getByLabel("Saturation en oxygène (SpO₂)").check();
  // Lien avec l'inventaire : l'objet (fictif) se choisit sur la fiche, qui mène à lui.
  await mine.getByLabel("Objet de l'inventaire").selectOption({ label: "Tensiomètre fictif de l'inventaire" });
  await mine.getByRole("button", { name: "Enregistrer la fiche" }).click();
  await expect(mine.getByText("Des mesures reçues")).toBeVisible();
  await expect(mine.getByText("Fait foi pour : saturation en oxygène (spo₂).")).toBeVisible();
  await expect(mine.getByRole("link", { name: "Tensiomètre fictif de l'inventaire" })).toHaveAttribute(
    "href",
    `/inventaire/objets/${inventoryObject}`,
  );
  await expect(mine.getByText(/Reçu sous le nom « Tensiomètre Fictif » : tension \(2,/)).toBeVisible();
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 720 });

  // Effacer les mesures de cet appareil : geste à part, confirmé ; la fiche reste.
  page.once("dialog", (dialog) => void dialog.accept());
  await received.getByRole("button", { name: "Effacer ces mesures : Tensiomètre Fictif" }).click();
  await expect(received.getByText("Apple Santé · Tensiomètre Fictif")).toHaveCount(0);
  await expect(mine.getByText("Noté, aucune mesure reçue")).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await mine.getByRole("button", { name: /^Modifier/ }).click();
  await mine.getByRole("button", { name: /Retirer la fiche « Tensiomètre du salon »/ }).click();
  await expect(mine.getByText(/Aucun appareil noté/)).toBeVisible();
  const stored = (await pool.query(`SELECT 1 FROM health_devices`)).rowCount;
  expect(stored).toBe(0);
});

test("Santé › Importer : zone protégée, colonnes décrites sans valeur, vérification à blanc, import, pas de doublon", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await page.goto("/sante/mesures/import");
  await expect(page.getByRole("heading", { name: "Reconfirmer ton identité" })).toBeVisible();
  const refused = await page.request.post("/api/medical/import", {
    data: { text: "a;b\n1;2", mapping: {}, apply: false },
    headers: { origin: E2E_BASE_URL },
  });
  expect(refused.status()).toBe(403);
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Importer des mesures", level: 1 })).toBeVisible();

  const csv = ["Date;Muscle;Commentaire", "03/12/2026 07:10;55,2;fictif", "04/12/2026;55,0;fictif", "05/12/2026 07:05;abc;fictif"].join(
    "\n",
  );
  await page
    .getByLabel(/^Fichier CSV/)
    .setInputFiles({ name: "balance-fictive.csv", mimeType: "text/csv", buffer: Buffer.from(csv, "utf8") });
  const columns = page.getByRole("table", { name: /^Colonnes du fichier/ });
  await expect(columns.getByRole("rowheader", { name: "Muscle" })).toBeVisible();
  // Les colonnes sont décrites, jamais leurs valeurs.
  await expect(page.getByText("55,2")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Vérifier sans rien écrire" })).toBeDisabled();
  await page.getByLabel("Contenu de la colonne Date").selectOption("date");
  await page.getByLabel("Contenu de la colonne Muscle").selectOption("muscle_mass");
  await page.getByLabel("Les dates sont écrites comme").selectOption("dmy");
  await page.getByLabel("Appareil ou application d'où vient le fichier").fill("Balance Fictive");
  await page.getByRole("button", { name: "Vérifier sans rien écrire" }).click();
  const result = page.getByRole("status", { name: "Résultat" });
  await expect(result.getByText("Vérification faite, rien n'est écrit.")).toBeVisible();
  await expect(result.getByText(/À ajouter : 1 ·/)).toBeVisible();
  await expect(result.getByText(/Écartées : 1 — pas d'heure/)).toBeVisible();
  await expect(result.getByText(/Écartées : 1 — valeur illisible/)).toBeVisible();
  expect((await pool.query(`SELECT 1 FROM health_observations WHERE source = 'file'`)).rowCount).toBe(0);
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Importer 1 observation" }).click();
  await expect(result.getByText("Import fait.")).toBeVisible();
  expect((await pool.query(`SELECT 1 FROM health_observations WHERE source = 'file'`)).rowCount).toBe(1);
  // Le même fichier revérifié : plus rien à ajouter.
  await page.getByRole("button", { name: "Vérifier sans rien écrire" }).click();
  await expect(result.getByText(/À ajouter : 0 · à corriger : 0 · déjà importées à l'identique : 1/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Importer \d/ })).toHaveCount(0);

  await page.goto("/sante/appareils");
  await expect(
    page.getByRole("region", { name: "Ce qui est reçu, par provenance" }).getByText("Fichier importé · Balance Fictive"),
  ).toBeVisible();
  await pool.query(`DELETE FROM health_observations WHERE source = 'file'`);
});

test("Aujourd'hui pour le lot 5, puis Strava jusqu'à sa porte : application enregistrée, accès refusé", async () => {
  await page.goto("/");
  const sport = page.getByRole("region", { name: /^Santé et sport/ });
  await expect(sport.getByText(/Séance du jour faite : A — Poussée\. ✓/)).toBeVisible();
  const journal = page.getByRole("region", { name: /Habitudes du jour/ });
  await expect(journal.getByRole("link", { name: "Journal écrit" })).toBeVisible();
  await expect(journal.getByRole("button", { name: "Décocher Lire 10 pages" })).toBeVisible();
  await expectNoA11yViolations(page);

  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.goto("/reglages/sport");
  await expect(page.getByRole("heading", { name: "Réglages du sport", level: 1 })).toBeVisible();
  const health = page.getByRole("region", { name: /Apple Santé/ });
  // En-tête, puis trois envois : la nuit, la course et les deux étapes du trek.
  await expect(health.getByRole("table", { name: "Derniers envois d'Apple Santé" }).getByRole("row")).toHaveCount(4);
  await expect(health.getByText(/Mesures reçues : .*sommeil \(1 jour/)).toBeVisible();
  const strava = page.getByRole("region", { name: /^Strava/ });
  await expect(strava.getByText("non branché")).toBeVisible();
  await expectNoA11yViolations(page);

  await strava.getByLabel("Client ID").fill("123456");
  await strava.getByLabel("Client Secret").fill("secret-strava-e2e-fictif");
  await strava.getByRole("button", { name: "Enregistrer l'application" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Application Strava enregistrée." })).toBeVisible();
  const saved = (await listAudit(pool, { limit: 20 })).filter((a) => a.action === "sport.strava_app_saved");
  expect(saved).toHaveLength(1);
  expect(JSON.stringify(saved)).not.toContain("secret-strava-e2e-fictif");

  // La page d'autorisation de Strava, simulée : on vérifie ce que SYLAS lui demande.
  await page.route("https://www.strava.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Strava (simulé)</title><p>Autoriser SYLAS ?</p>" }),
  );
  await strava.getByRole("button", { name: "Brancher Strava" }).click();
  await page.waitForURL(/^https:\/\/www\.strava\.com\/oauth\/authorize\?/);
  const authorize = new URL(page.url());
  expect(Object.fromEntries(authorize.searchParams)).toMatchObject({
    client_id: "123456",
    response_type: "code",
    redirect_uri: `${E2E_BASE_URL}/api/sport/strava/retour`,
    scope: "read,activity:read_all,profile:read_all",
    approval_prompt: "auto",
  });
  expect(authorize.searchParams.has("code_challenge")).toBe(false);
  const state = authorize.searchParams.get("state")!;
  await page.unroute("https://www.strava.com/**");

  // Alex refuse chez Strava : retour sur Réglages › Sport, rien n'est branché.
  await page.goto(`/api/sport/strava/retour?state=${encodeURIComponent(state)}&error=access_denied`);
  await expect(page).toHaveURL(/\/reglages\/sport\?erreur=/);
  await expect(page.getByRole("alert").filter({ hasText: "Branchement de Strava interrompu : accès refusé chez Strava." })).toBeVisible();
  expect((await pool.query(`SELECT 1 FROM connectors WHERE kind = 'strava'`)).rowCount).toBe(0);
  await expectNoA11yViolations(page);
});

test("Garmin (lot 20) : la clé essayée, Body Battery et VFC dans Santé › Mesures, une seule valeur par jour", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.goto("/reglages/sport");
  const panel = page.getByRole("region", { name: /^Garmin/ });
  await panel.getByLabel("Clé de l'API personnelle").fill("mauvaise-cle-garmin");
  await panel.getByRole("button", { name: "Brancher Garmin" }).click();
  await expect(panel.getByRole("alert")).toContainText("Clé refusée par Garmin");
  await panel.getByLabel("Clé de l'API personnelle").fill(FAKE_GARMIN_KEY);
  await panel.getByRole("button", { name: "Brancher Garmin" }).click();
  await expect(panel.getByRole("status")).toContainText("Garmin est branché");
  await expectNoA11yViolations(page);

  // Le worker lit Garmin : la VFC de Garmin remplace celle d'Apple Santé du même jour, sans doublon.
  const definition = findDefinition("garmin")!;
  const outcome = await runConnectorSync(
    pool,
    keyring,
    (await getConnector(pool, "garmin"))!,
    definition,
    createLogger("error", {}, () => {}),
    "manual",
  );
  expect(outcome).toMatchObject({ status: "ok" });
  const perDay = await pool.query(`SELECT count(*)::int AS n FROM health_metrics WHERE kind = 'hrv' GROUP BY day HAVING count(*) > 1`);
  expect(perDay.rowCount).toBe(0);

  await page.goto("/sante/mesures");
  const curves = page.getByRole("region", { name: "Évolution" });
  await expect(curves.getByRole("img", { name: /^Body Battery \(Garmin\).*dernière valeur 88/ })).toBeVisible();
  await expect(page.getByRole("table", { name: "Mesures des 30 derniers jours" }).getByRole("cell", { name: "52 ms" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("plan 39 : Sport en sections, aperçu 7/28/90 jours, même activité Apple Santé + Garmin, matériel relié à l'inventaire, Santé verrouillée", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  // La même marche, envoyée deux fois par Apple Santé : par Garmin Connect et par l'iPhone.
  const start = new Date(`${addDays(today, -2)}T16:00:00Z`);
  const walk = (id: string, minutes: number, extra: Record<string, unknown>) => ({
    id,
    name: "Outdoor Walk",
    start: hae(start),
    end: hae(new Date(start.getTime() + minutes * 60_000)),
    duration: minutes * 60,
    ...extra,
  });
  const sent = await page.request.post("/api/capture/sante", {
    headers: { authorization: `Bearer ${tokens.sante}` },
    data: {
      data: {
        workouts: [
          walk("E2E-GARMIN-WALK", 40, { distance: { qty: 3.6, units: "km" } }),
          walk("E2E-IPHONE-WALK", 39, { elevationUp: { qty: 42, units: "m" } }),
        ],
      },
    },
  });
  expect(sent.status()).toBe(200);
  expect((await sent.json()).workouts).toEqual({ created: 1, updated: 0, merged: 0, duplicates: 1 });

  // Les onglets du module, et l'aperçu en tête de page.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/sport");
  const tabs = page.getByRole("navigation", { name: "Sport" });
  for (const name of ["Aperçu", "Salle", "Course", "Trek", "Autres"])
    await expect(tabs.getByRole("link", { name, exact: true })).toBeVisible();
  // Refonte du 30/12/2026 : le plan, les progrès, le matériel et le journal sont des sous-onglets d'Aperçu.
  await expect(tabs.getByRole("link", { name: "Matériel", exact: true })).toHaveCount(0);
  const inOverview = page.getByRole("navigation", { name: "Dans Aperçu" });
  await expect(inOverview.getByRole("link", { name: "Vue d'ensemble" })).toHaveAttribute("aria-current", "page");
  for (const [name, path, title] of [
    ["Plan", "/sport/plan", "Plan d'entraînement"],
    ["Progrès", "/sport/progres", "Progrès"],
    ["Matériel", "/sport/materiel", "Matériel"],
    ["Journal", "/sport/seances", "Séances"],
  ] as const) {
    await page.getByRole("navigation", { name: "Dans Aperçu" }).getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Dans Aperçu" }).getByRole("link", { name, exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // L'onglet du module reste « Aperçu » sur chacune de ces pages.
    await expect(page.getByRole("navigation", { name: "Sport" }).getByRole("link", { name: "Aperçu", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/sport-sous-onglets.png` });
  await page.goto("/sport");
  const apercu = page.getByRole("region", { name: /^Aperçu/ });
  await expect(apercu.getByRole("link", { name: "28 jours" })).toHaveAttribute("aria-current", "page");
  await expect(apercu.getByText("Prévu et réalisé")).toBeVisible();
  await apercu.getByRole("link", { name: "7 jours" }).click();
  await expect(page).toHaveURL(/\/sport\?periode=7$/);
  await expect(page.getByRole("region", { name: /^Aperçu/ }).getByRole("link", { name: "7 jours" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.goto("/sport?periode=90");
  await expect(page.getByRole("region", { name: /^Aperçu/ }).getByRole("link", { name: "90 jours" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const sections = page.getByRole("region", { name: "Par section" });
  await expect(sections.getByRole("link", { name: "Autres" })).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan39-apercu-1440.png`, fullPage: true });

  // Autres : la marche comptée une fois, avec la distance de Garmin et le dénivelé de l'iPhone.
  await page.goto("/sport/autres?periode=7");
  await expect(page.getByRole("heading", { name: "Autres sports", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Par sport/ }).getByText("1 séance")).toBeVisible();
  const autres = page.getByRole("region", { name: /^Aperçu/ });
  await expect(autres.getByText("3,6 km")).toBeVisible();
  await expect(autres.getByText("42 m")).toBeVisible();
  // Salle : la rotation d'A et B ; aucune distance mesurée, ce qui se dit au lieu d'afficher zéro.
  await page.goto("/sport/salle");
  await expect(page.getByRole("heading", { name: "Salle", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Rotation/ }).getByRole("list", { name: "Séances de la rotation" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Aperçu/ }).getByText("non mesurée")).toBeVisible();
  await expectNoA11yViolations(page);
  await page.goto("/sport/course?periode=7");
  await expect(page.getByRole("heading", { name: "Course", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);
  // Les sorties ont leur sous-onglet (refonte du 30/12/2026).
  await page.goto("/sport/course?vue=sorties&periode=7");
  await expect(
    page
      .getByRole("region", { name: /^Séances/ })
      .getByRole("link")
      .first(),
  ).toBeVisible();
  await expectNoA11yViolations(page);

  // Matériel : relié à un objet de l'inventaire, sans le recopier ; le kilométrage reste lu par Sport.
  const object = await createObject(pool, { name: "Chaussures fictives de l'inventaire", category: "sport" }, "owner");
  await page.goto("/sport/materiel");
  const shoes = page.getByRole("region", { name: /Chaussures de course fictives/ });
  await shoes.getByLabel("Objet de l'inventaire").selectOption(object);
  await shoes.getByRole("button", { name: /^Relier/ }).click();
  await expect(shoes.getByRole("link", { name: "Chaussures fictives de l'inventaire" })).toBeVisible();
  const km = /^[\d\s\u202f,]+ km/.exec((await shoes.locator(".big").textContent())!.trim())![0];
  expect((await pool.query(`SELECT count(*)::int AS n FROM items WHERE title = 'Chaussures fictives de l''inventaire'`)).rows[0].n).toBe(1);
  await expectNoA11yViolations(page);
  await shoes.getByRole("link", { name: "Chaussures fictives de l'inventaire" }).click();
  const fromInventory = page.getByRole("region", { name: /^Matériel de sport/ });
  await expect(fromInventory.getByText(km)).toBeVisible();

  // Retiré : il reste listé avec ses kilomètres, l'objet relié compris.
  await page.goto("/sport/materiel");
  await openDetails("Modifier Chaussures de course fictives");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Retirer ce matériel" }).click();
  const retired = page.getByRole("region", { name: /^Matériel retiré/ });
  await expect(retired.getByText("Chaussures de course fictives")).toBeVisible();
  await expect(retired.getByText(km)).toBeVisible();
  await expect(retired.getByText("Chaussures fictives de l'inventaire")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of ["/sport", "/sport/materiel"]) {
    await page.goto(url);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await expectNoA11yViolations(page);
  }
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan39-materiel-390.png`, fullPage: true });
  await page.goto("/sport");
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan39-apercu-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });

  // Santé verrouillée : Sport s'ouvre (il ne montre aucune mesure), Santé demande de se reconfirmer.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await page.goto("/sport/autres?periode=7");
  await expect(page.getByRole("heading", { name: "Autres sports", level: 1 })).toBeVisible();
  await expect(page.getByText("78,4 kg")).toHaveCount(0);
  await page.goto("/sante/mesures");
  await expect(page.getByRole("heading", { name: "Reconfirmer ton identité" })).toBeVisible();
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
});

test("plan 40 : bibliothèque d'exercices, séances types détaillées, copie, instantané d'une séance faite, reprise sur téléphone", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/sport/plan");
  const library = page.getByRole("region", { name: /^Bibliothèque d'exercices/ });
  const exercises = [
    { name: "Développé couché", equipment: "barbell", primary: "Pectoraux", secondary: "Triceps" },
    { name: "Tractions", equipment: "bodyweight", primary: "Dos", secondary: "Biceps" },
  ];
  for (const e of exercises) {
    const add = library.locator("details", { has: page.locator("summary", { hasText: "Ajouter un exercice" }) });
    if (!(await add.evaluate((d) => (d as HTMLDetailsElement).open))) await add.locator("summary").click();
    await add.getByLabel("Nom", { exact: true }).fill(e.name);
    await add.getByLabel("Équipement").selectOption(e.equipment);
    await add.getByRole("group", { name: "Muscles principaux" }).getByLabel(e.primary, { exact: true }).check();
    await add
      .getByRole("group", { name: /Muscles secondaires/ })
      .getByLabel(e.secondary, { exact: true })
      .check();
    await add.getByRole("button", { name: "Ajouter à la bibliothèque" }).click();
    await expect(library.getByText(e.name, { exact: true })).toBeVisible();
  }
  await expect(library.getByText("2 exercices")).toBeVisible();
  await expectNoA11yViolations(page);

  // L'étoile : pleine au clic, l'exercice passe en premier ; vide au second clic, l'ordre alphabétique revient.
  const first = library.locator("ul.exercise-list > li").first();
  await expect(first).toContainText("Développé couché");
  await library.getByRole("button", { name: "Mettre une étoile à Tractions" }).click();
  await expect(library.getByRole("button", { name: "Retirer l'étoile de Tractions" })).toHaveAttribute("aria-pressed", "true");
  await expect(first).toContainText("Tractions");
  await expectNoA11yViolations(page);
  await library.getByRole("button", { name: "Retirer l'étoile de Tractions" }).click();
  await expect(first).toContainText("Développé couché");
  await expect(library.getByRole("button", { name: "Mettre une étoile à Tractions" })).toHaveAttribute("aria-pressed", "false");

  // La séance A détaillée : 4 × 8–10 à 62,5 kg, deux minutes de repos.
  const rotation = page.getByRole("region", { name: /^Rotation/ });
  const editorA = await openDetails("Exercices de A — Poussée");
  await editorA.getByRole("button", { name: "Ajouter un exercice à A — Poussée" }).click();
  await editorA.getByLabel("Exercice 1").selectOption({ label: "Développé couché — Barre" });
  await editorA.getByLabel("Séries").fill("4");
  await editorA.getByLabel("De", { exact: true }).fill("8");
  await editorA.getByLabel("À (facultatif)").fill("10");
  await editorA.getByLabel("Charge").fill("62,5");
  await editorA.getByLabel("Repos (secondes)").fill("120");
  await editorA.getByRole("button", { name: "Enregistrer les exercices de A — Poussée" }).click();
  const modelA = rotation.getByRole("list", { name: "Modèle de A — Poussée" });
  await expect(modelA.getByText("4 × 8–10 · 62,5 kg · repos 2 min")).toBeVisible();

  // Dupliquer : la copie arrive en fin de rotation avec ses exercices, puis se retire.
  await rotation.getByRole("button", { name: "Dupliquer A — Poussée", exact: true }).click();
  const copy = rotation.getByRole("list", { name: "Modèle de A — Poussée (copie)" });
  await expect(copy.getByText("4 × 8–10 · 62,5 kg · repos 2 min")).toBeVisible();
  await expect(rotation.getByText("3. A — Poussée (copie)")).toBeVisible();
  // Superset (31/12) : sur la copie, un second exercice enchaîné avec le premier ; la première ligne n'a pas la case.
  const editorCopy = await openDetails("Exercices de A — Poussée (copie)");
  await expect(editorCopy.getByRole("checkbox", { name: /En superset avec l'exercice précédent/ })).toHaveCount(0);
  await editorCopy.getByRole("button", { name: "Ajouter un exercice à A — Poussée (copie)" }).click();
  await editorCopy.getByLabel("Exercice 2").selectOption({ label: "Tractions — Poids du corps" });
  await editorCopy.getByRole("checkbox", { name: /En superset avec l'exercice précédent/ }).check();
  await editorCopy.getByRole("button", { name: "Enregistrer les exercices de A — Poussée (copie)" }).click();
  await expect(copy.getByRole("listitem").nth(1)).toContainText("En superset avec l'exercice précédent : Tractions");
  await expect(copy.getByRole("listitem").first()).not.toContainText("superset");
  await expectNoA11yViolations(page);
  const editCopy = await openDetails("Modifier A — Poussée (copie)");
  page.once("dialog", (d) => void d.accept());
  await editCopy.getByRole("button", { name: "Retirer de la rotation" }).click();
  await expect(copy).toHaveCount(0);

  // La séance A faite ce matin a gardé le modèle de ce jour-là (texte, sans exercices détaillés).
  const doneA = (
    await pool.query<{ item_id: string }>(
      `SELECT w.item_id FROM workouts w JOIN sport_routines r ON r.id = w.routine_id
        WHERE w.status = 'done' AND r.name = 'A — Poussée' ORDER BY w.started_at DESC LIMIT 1`,
    )
  ).rows[0]!.item_id;
  await page.goto(`/sport/seances/${doneA}`);
  const planned = page.getByRole("region", { name: /^Séance prévue ce jour-là/ });
  await expect(planned.getByText("le modèle a changé depuis", { exact: false })).toBeVisible();
  await expect(planned.getByText("Développé couché 4×8", { exact: false })).toBeVisible();
  await expect(planned.getByText("62,5 kg")).toHaveCount(0);
  await expectNoA11yViolations(page);

  // Sur le téléphone : la séance B commencée (tractions lestées de 10 lb), l'écran qui se recharge, la saisie reprise.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/sport/plan");
  const editorB = await openDetails("Exercices de B — Tirage");
  await editorB.getByRole("button", { name: "Ajouter un exercice à B — Tirage" }).click();
  await editorB.getByLabel("Exercice 1").selectOption({ label: "Tractions — Poids du corps" });
  await editorB.getByLabel("Séries").fill("5");
  await editorB.getByLabel("De", { exact: true }).fill("5");
  await editorB.getByLabel("Lest (facultatif)").fill("10");
  await editorB.getByLabel("Unité").selectOption("lb");
  await page.reload();
  const resumed = page.locator("details", { has: page.locator("summary", { hasText: "Exercices de B — Tirage" }) });
  await expect(resumed.getByRole("status")).toContainText("Brouillon repris sur cet appareil");
  await expect(resumed.getByLabel("Séries")).toHaveValue("5");
  await expect(resumed.getByLabel("Lest (facultatif)")).toHaveValue("10");
  await expect(resumed.getByLabel("Unité")).toHaveValue("lb");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // Le rechargement rend la page défilée : un onglet passe alors sous la barre fixe du téléphone, ce
  // qu'axe compte comme une cible masquée. Les autres contrôles à 390 px mesurent la page en haut : pareil ici.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan40-reprise-390.png`, fullPage: true });
  await resumed.getByRole("button", { name: "Enregistrer les exercices de B — Tirage" }).click();
  await expect(page.getByRole("list", { name: "Modèle de B — Tirage" }).getByText("5 × 5 · poids du corps + 10 lb")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Brouillon repris sur cet appareil")).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 1000 });
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan40-plan-1440.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });
});

test("plan 41 : séries réelles, dernière fois et records, correction, exercice sans charge, silhouette des muscles", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.setViewportSize({ width: 1440, height: 1000 });
  // Une seconde séance A, hier soir : son modèle détaillé (étape 40) est figé dessus.
  const routineA = (await pool.query<{ id: string }>(`SELECT id FROM sport_routines WHERE name = 'A — Poussée' AND archived_at IS NULL`))
    .rows[0]!.id;
  const created = await page.request.post("/api/sport/seances", {
    headers: { origin: E2E_BASE_URL },
    data: { sport: "strength", day: yesterday, time: "18:00", durationMinutes: 50, routineId: routineA },
  });
  expect(created.status()).toBe(201);
  const workoutId = (await created.json()).id as string;
  await page.goto(`/sport/seances/${workoutId}`);
  const series = page.getByRole("region", { name: /^Séries/ });
  const bench = series.getByRole("region", { name: "Développé couché" });
  await expect(bench.getByText("Prévu : 4 × 8–10 · 62,5 kg · repos 2 min")).toBeVisible();
  // Données insuffisantes : aucune série valide encore.
  await expect(bench.getByText(/Pas encore de série valide/)).toBeVisible();
  // Conseil de charge (30/12) : premier passage, la charge de base du modèle, sur le haut de la fourchette.
  await expect(bench.getByRole("note")).toContainText("Conseil du jour : 4 × 10 à 62,5 kg. Premier passage : ta charge de base.");
  // Une case par série prévue, remplie avec le conseil (31/12) : quatre cases, 10 × 62,5 kg chacune.
  const todo = bench.getByRole("list", { name: "Séries à faire de Développé couché" });
  await expect(todo.getByRole("listitem")).toHaveCount(4);
  await expect(bench.getByLabel("Série 1 de Développé couché : nombre fait")).toHaveValue("10");
  await expect(bench.getByLabel("Série 1 de Développé couché : poids en kg")).toHaveValue("62,5");
  // La saisie libre reste disponible, repliée, avec la charge du modèle.
  await bench.locator("summary", { hasText: "Noter autrement" }).click();
  await expect(bench.getByLabel("Charge Développé couché", { exact: true })).toHaveValue("62,5");
  await bench.locator("summary", { hasText: "Noter autrement" }).click();

  // Trois séries notées depuis leurs cases : deux à 8 répétitions, une à 70 kg.
  const done = bench.getByRole("list", { name: "Séries de Développé couché" });
  for (const [n, reps, load] of [
    [1, "8", "62,5"],
    [2, "8", "62,5"],
    [3, "3", "70"],
  ] as const) {
    await bench.getByLabel(`Série ${n} de Développé couché : nombre fait`).fill(reps);
    await bench.getByLabel(`Série ${n} de Développé couché : poids en kg`).fill(load);
    await bench.getByRole("button", { name: new RegExp(`^Série ${n} faite`) }).click();
    await expect(done.locator("> li")).toHaveCount(n);
    await expect(todo.getByRole("listitem")).toHaveCount(4 - n);
  }
  await expect(bench.getByText("Série 3 : 3 × 70 kg")).toBeVisible();
  await expect(bench.getByText(/Charge maximale : 70 kg/)).toBeVisible();

  // La série 3 était aidée : elle ne compte plus, et la charge maximale redescend.
  await bench.getByRole("button", { name: "Ne pas compter la série 3 de Développé couché" }).click();
  await expect(bench.getByText("(ne compte pas)")).toBeVisible();
  await expect(bench.getByText(/Charge maximale : 62,5 kg/)).toBeVisible();
  // La série 1 était de 9 répétitions : corrigée, le record à charge égale suit.
  await bench.locator("summary", { hasText: "Corriger" }).first().click();
  await bench.getByLabel("Répétitions série 1 de Développé couché", { exact: true }).fill("9");
  await bench.getByRole("button", { name: "Enregistrer la correction" }).click();
  await expect(bench.getByText("Série 1 : 9 × 62,5 kg")).toBeVisible();
  await expect(bench.getByText(/Répétitions à charge égale : 62,5 kg → 9/)).toBeVisible();

  // Un geste par série : la case note la série telle que conseillée (deux séries valides sur quatre jusqu'ici).
  await bench.getByRole("button", { name: /^Série 4 faite/ }).click();
  await expect(bench.getByText("Série 4 : 10 × 62,5 kg")).toBeVisible();
  await expect(bench.getByRole("button", { name: /^Série 5 faite/ })).toBeVisible();

  // Les séances de la même semaine, une ligne chacune : celle-ci marquée, les autres en lien.
  const weekPanel = page.getByRole("region", { name: /^Cette semaine-là/ });
  await expect(weekPanel.locator("[aria-current='page']")).toHaveText("Séance A — Poussée");
  await expect(weekPanel.getByRole("listitem").filter({ hasText: "Séance A — Poussée" }).first()).toContainText("Faite");

  // Sur un écran large, les séries d'un exercice se rangent côte à côte ; sur téléphone, l'une sous l'autre.
  const rows = bench.getByRole("list", { name: "Séries de Développé couché" }).locator("> li");
  const tops = async () => Promise.all([0, 1].map(async (i) => Math.round((await rows.nth(i).boundingBox())!.y)));
  const before = page.viewportSize()!;
  await page.setViewportSize({ width: 1440, height: 1000 });
  const wide = await tops();
  expect(wide[0]).toBe(wide[1]);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/seance-series-1440.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const narrow = await tops();
  expect(narrow[1]!).toBeGreaterThan(narrow[0]!);
  await page.setViewportSize(before);

  // L'étoile se pose aussi depuis la fiche de la séance, et « Suivi » ouvre la page de l'exercice.
  await bench.getByRole("button", { name: "Mettre une étoile à Développé couché" }).click();
  await expect(bench.getByRole("button", { name: "Retirer l'étoile de Développé couché" })).toHaveAttribute("aria-pressed", "true");
  await bench.getByRole("link", { name: "Suivi de Développé couché" }).click();
  await expect(page.getByRole("heading", { name: "Développé couché", level: 1 })).toBeVisible();
  const nextTime = page.getByRole("region", { name: /^Prochaine fois/ });
  // Trois séries valides sur quatre visées à 62,5 kg : presque réussi, même charge. La forme du jour est basse
  // (mesures du test « forme du jour », plus haut) : une série de moins, et la page le dit.
  await expect(nextTime).toContainText("3 × 10 à 62,5 kg");
  await expect(nextTime).toContainText("Presque réussi la dernière fois");
  await expect(nextTime).toContainText("Forme du jour basse : une série de moins.");
  await expect(
    page.getByRole("img", { name: /Charge de travail des 1 dernières séances : 62,5 kg, puis 62,5 kg conseillés/ }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: /^Dernières séances/ })).toContainText("9 · 8 · 10");
  await expect(page.getByRole("region", { name: /^Comment le conseil est calculé/ })).toContainText("+ 2,5 kg pour cet exercice");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/suivi-exercice-1440.png`, fullPage: true });
  await page.getByRole("button", { name: "Retirer l'étoile de Développé couché" }).click();
  await expect(page.getByRole("button", { name: "Mettre une étoile à Développé couché" })).toHaveAttribute("aria-pressed", "false");
  await page.goto(`/sport/seances/${workoutId}`);

  // Un exercice hors programme, sans charge.
  await series.getByLabel("Autre exercice").selectOption({ label: "Tractions" });
  await series.getByLabel("Répétitions de la 1re série").fill("12");
  await series.getByRole("button", { name: "Ajouter à la séance" }).click();
  const pullups = series.getByRole("region", { name: "Tractions" });
  await expect(pullups.getByText("Série 1 : 12 au poids du corps")).toBeVisible();
  await expect(pullups.getByText(/Charge maximale : sans lest jusqu'ici/)).toBeVisible();
  await expect(pullups.getByText("12 répétitions sans charge")).toBeVisible();

  // La silhouette et son équivalent texte : ce qui a été fait.
  const muscles = page.getByRole("region", { name: /^Muscles/ });
  await expect(muscles.getByRole("img", { name: /Principaux : Pectoraux, Dos/ })).toBeVisible();
  await expect(muscles.getByText(/secondaires : Triceps, Biceps/)).toBeVisible();
  await expect(muscles.getByText("D'après les séries notées.")).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan41-seance-1440.png`, fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // Le rechargement reprend la position de défilement de l'écran large : les onglets du module peuvent alors
  // passer sous la barre du haut, collée en haut, et axe les compte « cachés ». On relit la page depuis son début,
  // comme la recette (recette.spec.ts).
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan41-seance-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });
});

test("plan 42 : modèles de sortie, planifier dans l'agenda, lien séance ⇄ rendez-vous, import rapproché, répétition annulée, séance libre", async () => {
  // Le jour relu au début du test, pas au chargement du fichier : une suite lancée avant minuit avait un jour de
  // retard sur le serveur dès minuit passé (compte à rebours, séance « d'hier »), et le test échouait à tort.
  const today = localDate();
  const yesterday = addDays(today, -1);
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.setViewportSize({ width: 1440, height: 1000 });
  // Un calendrier modifiable, comme après « Connecter Apple Calendar » (le test de l'agenda en crée un ; sinon, celui-ci).
  const writable = (await pool.query(`SELECT 1 FROM calendars WHERE writable AND sync_enabled AND removed_at IS NULL`)).rowCount;
  if (!writable)
    await withTransaction(pool, async (client) => {
      await client.query(
        `INSERT INTO connectors (id, kind, label, enabled) VALUES ('e2e-sport-agenda', 'demo-calendar', 'Agenda sport e2e', false)`,
      );
      await syncCalendarList(
        client,
        "e2e-sport-agenda",
        [{ url: "https://calendrier.example.test/sport/", displayName: "Agenda sport e2e", color: null, ctag: null }],
        { writable: true, actor: "system" },
      );
    });

  // Course : le modèle de départ « Fractionné », ajusté à 8 × 400 m.
  await page.goto("/sport/course?vue=modeles");
  const sorties = page.getByRole("region", { name: /^Modèles de sortie/ });
  await sorties.getByRole("button", { name: "Créer « Fractionné »" }).click();
  await expect(
    sorties.getByText("Échauffement 15 min facile · 6 × 400 m rapide, récup 1 min 30 · Retour au calme 10 min facile"),
  ).toBeVisible();
  await sorties.locator("summary", { hasText: "Modifier Fractionné" }).click();
  const blocks = sorties.getByRole("list", { name: "Blocs de Fractionné" });
  await blocks.getByRole("listitem").nth(1).getByLabel("Répétitions").fill("8");
  await sorties.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(sorties.getByText(/8 × 400 m rapide, récup 1 min 30/).first()).toBeVisible();
  await expectNoA11yViolations(page);

  // Depuis le modèle : « Planifier dans l'agenda », chaque semaine, deux fois, à partir d'hier matin.
  await sorties.getByRole("link", { name: "Planifier dans l'agenda : Fractionné" }).click();
  await expect(page.getByRole("heading", { name: "Planifier une séance", level: 1 })).toBeVisible();
  const form = page.getByRole("region", { name: /^Nouvelle séance/ });
  await expect(form.getByRole("radio", { name: "Course" })).toBeChecked();
  await expect(form.getByText("Séance : Fractionné")).toBeVisible();
  // « + » ouvre la bibliothèque de la section, filtrée.
  await form.getByRole("button", { name: "+ Choisir dans la bibliothèque Course" }).click();
  const library = form.getByRole("region", { name: "Bibliothèque Course" });
  await expect(library.getByRole("button", { name: "Choisir Fractionné" })).toBeVisible();
  await expect(library.getByText("A — Poussée")).toHaveCount(0);
  await library.getByRole("button", { name: "Choisir Fractionné" }).click();
  await form.getByLabel("Jour").fill(yesterday);
  await form.getByLabel("Heure").fill("07:00");
  await form.getByLabel("Répéter").selectOption("2");
  await form.getByRole("button", { name: "Planifier dans l'agenda" }).click();
  const plannedList = form.getByRole("list", { name: "Séances planifiées" });
  await expect(plannedList.getByRole("listitem")).toHaveCount(2);
  await expectNoA11yViolations(page);

  // Séance libre : Autres, + , Vélo, demain.
  await form.getByRole("radio", { name: "Autres" }).check();
  await form.getByRole("button", { name: "+ Choisir dans la bibliothèque Autres" }).click();
  await form.getByRole("region", { name: "Bibliothèque Autres" }).getByRole("button", { name: "Choisir Vélo" }).click();
  await expect(form.getByText("Séance : Vélo")).toBeVisible();
  await form.getByLabel("Jour").fill(addDays(today, 1));
  await form.getByLabel("Heure").fill("10:00");
  await form.getByLabel("Répéter").selectOption("1");
  await form.getByRole("button", { name: "Planifier dans l'agenda" }).click();
  await expect(plannedList.getByRole("listitem")).toHaveCount(1);

  // La séance d'hier : son rendez-vous, et depuis le rendez-vous, la séance (le même lien, dans les deux sens).
  const first = (
    await pool.query<{ item_id: string }>(
      `SELECT w.item_id FROM workouts w JOIN sport_run_templates t ON t.id = w.run_template_id
        WHERE w.status = 'planned' AND t.name = 'Fractionné' ORDER BY w.started_at LIMIT 1`,
    )
  ).rows[0]!.item_id;
  await page.goto(`/sport/seances/${first}`);
  await expect(page.getByText(/Sortie prévue : Échauffement 15 min facile · 8 × 400 m/)).toBeVisible();
  await page.getByRole("link", { name: "voir le rendez-vous" }).click();
  await expect(page.getByRole("heading", { name: "Course — fractionné", level: 1 })).toBeVisible();
  const seance = page.getByRole("region", { name: /^Séance/ });
  await expect(seance.getByText(/Le détail reste dans Sport/)).toBeVisible();
  await expectNoA11yViolations(page);
  await seance.getByRole("link", { name: "Fractionné" }).click();
  await expect(page).toHaveURL(new RegExp(`/sport/seances/${first}$`));
  // Ce qui part vers Apple Calendar : un titre générique, aucune note, aucun bloc.
  const sent = (
    await pool.query<{ ics: string }>(
      `SELECT e.ics FROM calendar_events e JOIN item_links l ON l.to_item_id = e.item_id AND l.relation = 'planned_in' WHERE l.from_item_id = $1`,
      [first],
    )
  ).rows[0]!.ics;
  const texts = sent.split(/\r?\n/).filter((line) => /^(SUMMARY|DESCRIPTION|LOCATION|COMMENT|X-[A-Z-]+)[;:]/.test(line));
  expect(texts).toEqual(["SUMMARY:Course — fractionné"]);
  for (const secret of ["× 400", "400 m", "Échauffement", "Fractionné"]) expect(sent).not.toContain(secret);

  // La montre envoie la course d'hier à 7 h 10 : elle devient cette séance, sans en créer une seconde.
  const runsBefore = (await pool.query(`SELECT 1 FROM workouts WHERE status = 'done' AND sport = 'running'`)).rowCount!;
  const start = new Date(`${yesterday}T06:10:00Z`);
  const sentRun = await page.request.post("/api/capture/sante", {
    headers: { authorization: `Bearer ${tokens.sante}` },
    data: {
      data: {
        workouts: [
          {
            id: "E2E-PLAN-42",
            name: "Outdoor Run",
            start: hae(start),
            end: hae(new Date(start.getTime() + 48 * 60_000)),
            duration: 48 * 60,
            distance: { qty: 8.3, units: "km" },
          },
        ],
      },
    },
  });
  expect((await sentRun.json()).workouts).toMatchObject({ created: 0, merged: 1 });
  expect((await pool.query(`SELECT 1 FROM workouts WHERE status = 'done' AND sport = 'running'`)).rowCount).toBe(runsBefore + 1);
  await page.reload();
  await expect(page.getByText(/Sortie prévue ce jour-là : Échauffement 15 min facile · 8 × 400 m/)).toBeVisible();
  await expect(page.getByText("Prévue dans l'agenda :")).toBeVisible();

  // La suivante de la série : annulée (avec son rendez-vous).
  const second = (
    await pool.query<{ item_id: string }>(
      `SELECT w.item_id FROM workouts w JOIN sport_run_templates t ON t.id = w.run_template_id
        WHERE w.status = 'planned' AND t.name = 'Fractionné' ORDER BY w.started_at LIMIT 1`,
    )
  ).rows[0]!.item_id;
  await page.goto(`/sport/seances/${second}`);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Annuler celle-ci et la suite" }).click();
  await expect(page.getByText("Séance annulée.")).toBeVisible();

  // Sport, par le lien de la confirmation : ce qui reste prévu (le vélo de demain), à 390 px.
  await page.getByRole("link", { name: "Revenir à Sport" }).click();
  await expect(page).toHaveURL(/\/sport$/);
  const prevues = page.getByRole("region", { name: /^Séances prévues/ });
  await expect(prevues.getByRole("link", { name: /Vélo/ })).toBeVisible();
  await expect(prevues.getByRole("link", { name: /Fractionné/ })).toHaveCount(0);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan42-sport-1440.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of ["/sport/planifier?section=salle", "/sport/course", "/sport/course?vue=modeles", "/sport/course?vue=previsions"]) {
    await page.goto(url);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await expectNoA11yViolations(page);
  }
  await page.goto("/sport/planifier?section=salle");
  await page.getByRole("button", { name: "+ Choisir dans la bibliothèque Salle" }).click();
  await expect(page.getByRole("region", { name: "Bibliothèque Salle" }).getByRole("button", { name: "Choisir A — Poussée" })).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan42-planifier-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });
});

test("plan 43 : objectif daté, étapes, modification, abandon, date passée, résultat confirmé et Hall of Fame une seule fois", async () => {
  // Le jour relu au début du test, pas au chargement du fichier : une suite lancée avant minuit avait un jour de
  // retard sur le serveur dès minuit passé (compte à rebours, séance « d'hier »), et le test échouait à tort.
  const today = localDate();
  const yesterday = addDays(today, -1);
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/sport/progres");
  const form = await openDetails("Ajouter un objectif");
  await form.getByLabel("Course datée").check();
  await form.getByLabel("Objectif", { exact: true }).fill("Semi fictif du plan 43");
  await form.getByLabel("Épreuve (facultatif)").fill("Semi de Fictiville");
  await form.getByLabel("Jour de la course").fill(addDays(today, 30));
  await form.getByLabel("Distance (km)").fill("21,1");
  await form.getByLabel("Temps visé (min, facultatif)").fill("120");
  // L'option Hall of Fame est décochée par défaut.
  await expect(form.getByLabel("Inscrire le résultat confirmé au Hall of Fame")).not.toBeChecked();
  await form.getByRole("button", { name: "Ajouter l'objectif" }).click();
  await expect(form.getByText("Objectif ajouté.")).toBeVisible();

  // Lien direct vers la fiche, puis retour au sport et retour à la fiche.
  await page.getByRole("link", { name: "Semi fictif du plan 43" }).click();
  await expect(page).toHaveURL(/\/sport\/objectifs\/[0-9a-f-]{36}$/);
  const goalUrl = page.url();
  const goalId = goalUrl.split("/").pop()!;
  await expect(page.getByRole("heading", { level: 1, name: "Semi fictif du plan 43" })).toBeVisible();
  const course = page.getByRole("region", { name: /^La course/ });
  await expect(course.getByText("Semi de Fictiville")).toBeVisible();
  // L'allure d'abord depuis le 29/12/2026 (réglage « Allure par km » par défaut).
  await expect(course.getByText("5:41 /km · 2 h 00 min 00 s")).toBeVisible();
  await expect(course.getByText("dans 4 semaines et 2 jours")).toBeVisible();
  await page.getByRole("link", { name: "Sport", exact: true }).first().click();
  await expect(page).toHaveURL(/\/sport$/);
  await page
    .getByRole("region", { name: /^Objectifs/ })
    .getByRole("link", { name: "Semi fictif du plan 43" })
    .click();
  await expect(page).toHaveURL(goalUrl);

  // Une étape, ajoutée depuis la fiche : à venir.
  const progression = page.getByRole("region", { name: /^Progression/ });
  await progression.locator("summary", { hasText: "Ajouter ou retirer une étape" }).click();
  await progression.getByLabel("Étape", { exact: true }).fill("Sortie de 15 km");
  await progression.getByLabel("Distance (km, facultatif)").fill("15");
  await progression.getByRole("button", { name: "Ajouter l'étape" }).click();
  await expect(progression.getByText(/· à venir · 15,0 km/)).toBeVisible();
  await expect(progression.getByText("0/1")).toBeVisible();

  // Modification : nouveau titre et course avancée à hier (date passée).
  const edit = page.getByRole("region", { name: /^Modifier/ });
  await edit.getByLabel("Objectif", { exact: true }).fill("Semi fictif avancé");
  await edit.getByLabel("Jour de la course").fill(yesterday);
  await edit.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Semi fictif avancé" })).toBeVisible();
  await expect(page.getByText(/date passée, résultat à confirmer/).first()).toBeVisible();

  // Abandon : plus de confirmation possible ; reprise.
  await edit.getByRole("button", { name: /^Abandonner/ }).click();
  await expect(page.getByText("Semi de Fictiville · abandonné", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirmer le résultat" })).toHaveCount(0);
  await edit.getByRole("button", { name: /^Reprendre/ }).click();
  await expect(page.getByRole("button", { name: "Confirmer le résultat" })).toBeVisible();

  // Temps officiel confirmé, option désactivée : rien au Hall of Fame.
  const result = page.getByRole("region", { name: /^Résultat/ });
  await result.getByLabel("Temps officiel").fill("1:58:30");
  await result.getByRole("button", { name: "Confirmer le résultat" }).click();
  await expect(result.getByText("Temps officiel : 1 h 58 min 30 s")).toBeVisible();
  await expect(result.getByText("temps visé tenu")).toBeVisible();
  const count = async () =>
    (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM trophies WHERE code = $1`, [`objectif-sport-${goalId}`])).rows[0]!.n;
  expect(await count()).toBe(0);
  await expect(result.getByRole("link", { name: "voir le trophée" })).toHaveCount(0);

  // L'option cochée : inscrit, une seule fois même cochée à nouveau.
  await result.getByLabel("Inscrire le résultat confirmé au Hall of Fame").check();
  await expect(result.getByRole("link", { name: "voir le trophée" })).toBeVisible();
  for (const hallOfFame of [false, true]) {
    const r = await page.request.patch(`/api/sport/objectifs/${goalId}`, { headers: { origin: E2E_BASE_URL }, data: { hallOfFame } });
    expect(r.status()).toBe(200);
  }
  const again = await page.request.post(`/api/sport/objectifs/${goalId}/resultat`, {
    headers: { origin: E2E_BASE_URL },
    data: { seconds: 7110 },
  });
  expect(await again.json()).toMatchObject({ changed: false, inscribed: false });
  expect(await count()).toBe(1);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan43-objectif-1440.png`, fullPage: true });

  // Le trophée, et son chemin de retour vers le sport.
  await result.getByRole("link", { name: "voir le trophée" }).click();
  await expect(page).toHaveURL(/\/hall-of-fame#trophee-/);
  // La navigation du routeur ne pose pas toujours :target : le trophée se vise par l'ancre de l'adresse.
  const trophy = page.locator(`li#${new URL(page.url()).hash.slice(1)}`);
  await expect(trophy.locator("strong")).toHaveText("Semi de Fictiville en 1 h 58 min 30 s");
  await trophy.getByRole("link", { name: /^Voir dans Sport/ }).click();
  await expect(page).toHaveURL(goalUrl);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan43-objectif-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });
});

test("plan 44 : conseils coupés par défaut, semaine proposée et expliquée, modifiée, chevauchement refusé, inscrite après vérification", async () => {
  // Le jour relu au début du test (voir « plan 42 ») : jamais un jour de retard sur le serveur après minuit.
  const today = localDate();
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const nextWeek = startOfWeek(addDays(today, 7));
  // Coupés par défaut : rien n'est proposé.
  // L'ancienne adresse « Conseils » renvoie dans Plan (conseiller unique, 31/12/2026), en gardant la semaine.
  await page.goto(`/sport/conseils?semaine=${nextWeek}`);
  await expect(page).toHaveURL(new RegExp(`/sport/plan\\?semaine=${nextWeek}#proposition$`));
  await expect(page.getByRole("heading", { level: 1, name: "Plan d'entraînement" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Dans Aperçu" }).getByRole("link", { name: "Conseils" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: /^Proposition pour la semaine/ })).toContainText(
    "SYLAS peut aussi proposer une semaine entière",
  );
  const settings = page.getByRole("region", { name: /^Jours et forme/ });
  // Quatre jours d'entraînement le temps du test ; les jours d'avant sont remis à la fin.
  const savedDays = (await pool.query<{ training_weekdays: number[] }>(`SELECT training_weekdays FROM sport_settings`)).rows[0]!
    .training_weekdays;
  for (const day of ["Lundi", "Mercredi", "Vendredi", "Samedi"]) await settings.getByLabel(day, { exact: true }).check();
  await settings.getByLabel(/Proposer une semaine d'entraînement/).check();
  await settings.getByRole("button", { name: "Enregistrer" }).click();
  await expect(settings.getByText("Réglages enregistrés.")).toBeVisible();

  // Un rendez-vous fictif le lundi de la semaine prochaine, de 12 h à 13 h.
  await createLocalEvent(
    pool,
    { title: "Rendez-vous fictif plan 44", startDate: nextWeek, startTime: "12:00", durationMinutes: 60 },
    "owner",
  );
  const before = (await pool.query(`SELECT count(*)::int AS n FROM workouts WHERE status = 'planned'`)).rows[0].n as number;
  const calls = (await pool.query(`SELECT count(*)::int AS n FROM ai_calls`)).rows[0].n as number;

  await page.goto("/sport");
  await page.getByRole("link", { name: "Semaine proposée" }).click();
  await expect(page).toHaveURL(/\/sport\/plan#proposition$/);
  await page.goto(`/sport/plan?semaine=${nextWeek}#proposition`);
  const proposal = page.getByRole("region", { name: /^Proposition/ });
  const lines = proposal.locator("li.coach-line");
  await expect(lines.first()).toBeVisible();
  const count = await lines.count();
  expect(count).toBeGreaterThan(0);
  // Chaque suggestion dit pourquoi ; le calcul est local, sans IA.
  for (let i = 0; i < count; i++) expect(await lines.nth(i).locator(".coach-reasons li").count()).toBeGreaterThan(1);
  const why = page.getByRole("region", { name: /^Pourquoi/ });
  await expect(why.getByText(/Sur place, par des règles écrites, sans IA ni appel payant/)).toBeVisible();
  await expect(why.getByText("Données manquantes")).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan44-conseils-1440.png`, fullPage: true });

  // Modifier : la première séance passe le lundi à midi, par-dessus le rendez-vous.
  const first = lines.first();
  await first.getByLabel(/^Jour — /).selectOption(nextWeek);
  await first.getByLabel(/^Heure — /).fill("12:00");
  await proposal.getByRole("button", { name: "Vérifier avant d'inscrire" }).click();
  const review = proposal.getByRole("region", { name: "À inscrire dans l'agenda" });
  // Le lundi précisément : selon l'agenda du moment, une autre séance de la semaine peut aussi tomber à midi.
  await expect(review.getByText(/^lundi .* à 12:00 — /)).toBeVisible();
  await review.getByRole("button", { name: "Inscrire dans l'agenda" }).click();
  await expect(proposal.getByText(/chevauche un rendez-vous de l'agenda/)).toBeVisible();
  expect((await pool.query(`SELECT count(*)::int AS n FROM workouts WHERE status = 'planned'`)).rows[0].n).toBe(before);

  // Corrigée à 14 h, puis inscrite après vérification.
  await first.getByLabel(/^Heure — /).fill("14:00");
  await proposal.getByRole("button", { name: "Vérifier avant d'inscrire" }).click();
  // Entre 14 h et 15 h, l'heure habituelle des séances du test est aussi 14 h : une autre ligne peut porter la même heure.
  await expect(review.getByText(/à 14:00 — /).first()).toBeVisible();
  await review.getByRole("button", { name: "Inscrire dans l'agenda" }).click();
  await expect(proposal.getByText(new RegExp(`${count} séances? inscrites? dans l'agenda`))).toBeVisible();
  await expect
    .poll(async () => (await pool.query(`SELECT count(*)::int AS n FROM workouts WHERE status = 'planned'`)).rows[0].n)
    .toBe(before + count);
  // Même raison que plus haut : entre 14 h et 15 h, deux séances inscrites portent cette heure.
  await expect(
    page
      .getByRole("region", { name: /^Semaine du/ })
      .getByText(/· 14:00/)
      .first(),
  ).toBeVisible();
  // Page relue : la confirmation reste, même quand la proposition n'a plus rien à proposer.
  await expect(proposal.getByText(new RegExp(`${count} séances? inscrites? dans l'agenda`))).toBeVisible();
  expect((await pool.query(`SELECT count(*)::int AS n FROM ai_calls`)).rows[0].n).toBe(calls);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan44-conseils-390.png`, fullPage: true });
  await pool.query(`UPDATE sport_settings SET training_weekdays = $1`, [savedDays]);
  await page.setViewportSize({ width: 1280, height: 720 });
});

test("conseil sport par IA : éteint par défaut, demandé une fois « Sport et forme » coché, affiché dans Aperçu et Course, puis effacé", async () => {
  const ai = new FakeAnthropicRemote(E2E_FAKE_AI_URL);
  await pool.query(`DELETE FROM sport_ai_advice`);
  const before = (await pool.query<{ categories: string[] }>(`SELECT categories FROM ai_providers WHERE id = 'anthropic'`)).rows[0]!
    .categories;
  try {
    // Par défaut : rien ne part, et la page dit comment l'activer.
    await page.goto("/sport");
    const panel = page.getByRole("region", { name: /^Conseil par IA/ });
    await expect(panel.getByText(/Pas activé/)).toBeVisible();
    await expect(panel.getByRole("link", { name: "Réglages › IA" })).toHaveAttribute("href", "/reglages/ia");
    await expect(panel.getByRole("button", { name: "Demander un conseil" })).toHaveCount(0);

    // Alex coche « Sport et forme » pour Claude (ici en base : la case est celle de Réglages › IA).
    await pool.query(
      `UPDATE ai_providers SET enabled = true, categories = array_append(array_remove(categories, 'sante'), 'sante') WHERE id = 'anthropic'`,
    );
    // Un jour de la fenêtre sans séance prévue, pour « Ta semaine, proposée » (les parcours d'avant en ont planifié).
    const window = planWindow(today);
    const taken = new Set((await listPlannedSessions(pool, { from: window.from, to: window.to })).map((p) => localDate(p.start)));
    let freeDay: string | null = null;
    for (let day = window.from; day <= window.to; day = addDays(day, 1)) {
      if (!taken.has(day)) {
        freeDay = day;
        break;
      }
    }
    await ai.reset();
    await ai.queue(
      reply.json({
        overview: { headline: "Tu es dans le rythme", text: "Deux sorties cette semaine. Garde la prochaine facile." },
        week: { text: "Quatre semaines régulières, la course monte doucement." },
        month: { text: "Un mois régulier, la course en hausse." },
        gym: { review: "", next: [] },
        run: {
          gap: "Ton allure se rapproche de celle visée.",
          next: [{ day: addDays(today, 2), session: "6 km facile", why: "Récupérer après la dernière sortie" }],
        },
        plan: freeDay ? [{ day: freeDay, ref: "s1", why: "Reprendre la rotation" }] : [],
      }),
    );
    await page.reload();
    await page
      .getByRole("region", { name: /^Conseil par IA/ })
      .getByRole("button", { name: "Demander un conseil" })
      .click();
    const advice = page.getByRole("region", { name: /^Conseil$/ });
    await expect(advice.getByText("Tu es dans le rythme")).toBeVisible();
    await expect(advice.getByText("Quatre semaines régulières, la course monte doucement.")).toBeVisible();
    await expect(advice.getByText(/Écrit par l'IA .* Un avis, pas une consigne\./)).toBeVisible();
    // Bilan du mois (lot 5 de la refonte) : les chiffres de SYLAS, puis la phrase de l'IA.
    const month = page.getByRole("region", { name: /^Bilan de / });
    await expect(month.getByText("Jours actifs")).toBeVisible();
    await expect(month.getByText("Un mois régulier, la course en hausse.")).toBeVisible();
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES)
      await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/conseil-ia-apercu.png`, fullPage: true });
    expect((await ai.state()).count).toBe(1);

    // Un seul conseiller (31/12/2026) : la séance proposée par l'IA se décide dans Sport › Plan, avec les règles.
    if (freeDay) {
      await advice.getByRole("link", { name: "les voir dans le conseil de la semaine" }).click();
      await expect(page).toHaveURL(/\/sport\/plan#conseils-semaine$/);
      const week = page.getByRole("region", { name: /^Conseil de la semaine/ });
      await expect(week.getByText("Tu es dans le rythme")).toBeVisible();
      const proposals = week.getByRole("list", { name: "Propositions du conseiller" });
      const added = proposals.getByRole("listitem").filter({ hasText: "Reprendre la rotation" });
      await expect(added).toContainText("Ajouter");
      await expect(added).toContainText("IA");
      await expectNoA11yViolations(page);
      if (process.env.SYLAS_E2E_CAPTURES)
        await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/conseiller-unique-plan.png`, fullPage: true });
      await added.getByRole("button", { name: /^Accepter/ }).click();
      await expect(week.getByText("Séance inscrite à l'agenda.")).toBeVisible();
      await expect(proposals.getByRole("listitem").filter({ hasText: "Reprendre la rotation" })).toHaveCount(0);
      const planned = (await listPlannedSessions(pool, { from: freeDay, to: freeDay })).filter((p) => p.state === "upcoming");
      expect(planned).toHaveLength(1);
      // La séance d'essai ne doit pas peser sur les parcours suivants.
      await cancelPlannedSession(pool, planned[0]!.workoutId, { scope: "one" }, "owner");

      // L'historique : l'avis de l'IA (lu) et la proposition acceptée ; un conseil s'efface.
      await week.getByRole("link", { name: "Historique des conseils" }).click();
      await expect(page.getByRole("heading", { name: "Historique des conseils", level: 1 })).toBeVisible();
      const history = page.getByRole("list", { name: "Historique des conseils" });
      await expect(history.getByRole("listitem").filter({ hasText: "Reprendre la rotation" })).toContainText("Accepté");
      await expect(history.getByRole("listitem").filter({ hasText: "Tu es dans le rythme" })).toContainText("Lu");
      await expectNoA11yViolations(page);
      if (process.env.SYLAS_E2E_CAPTURES)
        await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/conseiller-unique-historique.png`, fullPage: true });
      await page.getByRole("navigation", { name: "Sujet des conseils" }).getByRole("link", { name: "Course" }).click();
      await expect(history.getByRole("listitem")).toHaveCount(1);
      await history.getByRole("button", { name: /^Effacer : / }).click();
      await expect(page.getByText(/Aucun conseil pour l'instant/)).toBeVisible();
      await pool.query(`DELETE FROM sport_advice_log`);
    }

    await page.goto("/sport/course");
    const run = page.getByRole("region", { name: /^Conseil · Course/ });
    await expect(run.getByText("Ton allure se rapproche de celle visée.")).toBeVisible();
    await expect(run.getByRole("cell", { name: "6 km facile" })).toBeVisible();
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES)
      await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/conseil-ia-course.png`, fullPage: true });
    // Salle : rien à dire, donc pas de bloc.
    await page.goto("/sport/salle");
    await expect(page.getByRole("region", { name: /^Conseil · Salle/ })).toHaveCount(0);
    await expectNoA11yViolations(page);
    // « Prochaine séance » (conseiller unique, étape 4) : la séance qui vient, une charge par exercice.
    const rotation = await rotationState(pool, localDate());
    const coming =
      rotation.plan.kind === "none"
        ? null
        : rotation.plan.kind === "done"
          ? nextRoutine(rotation.routines, await lastDoneRoutineId(pool))
          : rotation.plan.routine;
    // La rotation existe depuis les parcours d'avant : sans elle, ce bloc ne serait pas essayé du tout.
    expect(coming).not.toBeNull();
    if (coming) {
      const routineId = coming.id;
      const kept = await pool.query(`SELECT * FROM sport_routine_exercises WHERE routine_id = $1`, [routineId]);
      const exercise = await createExercise(
        pool,
        { name: "Développé (e2e charges)", equipment: "barbell", primaryMuscles: ["chest"] },
        "owner",
      );
      try {
        if (kept.rowCount === 0)
          await setRoutineExercises(pool, routineId, { exercises: [{ exerciseId: exercise, sets: 3, targetMin: 8, load: 60 }] }, "owner");
        await page.reload();
        const nextSession = page.getByRole("region", { name: /^Prochaine séance · / });
        await expect(nextSession.getByRole("list").getByRole("listitem").first()).toBeVisible();
        if (kept.rowCount === 0) {
          await expect(nextSession.getByText("Développé (e2e charges)")).toBeVisible();
          await expect(nextSession.getByText(/3 × 8 à 60 kg/)).toBeVisible();
          await expect(nextSession.getByText(/Rien à changer/)).toBeVisible();
        }
        await expectNoA11yViolations(page);
        if (process.env.SYLAS_E2E_CAPTURES)
          await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/salle-prochaine-seance.png`, fullPage: true });
      } finally {
        if (kept.rowCount === 0) await pool.query(`DELETE FROM sport_routine_exercises WHERE routine_id = $1`, [routineId]);
        await pool.query(`UPDATE sport_exercises SET archived_at = now() WHERE id = $1`, [exercise]);
      }
    }

    await page.goto("/sport");
    await page
      .getByRole("region", { name: /^Conseil$/ })
      .getByRole("button", { name: "Effacer ce conseil" })
      .click();
    await expect(page.getByRole("region", { name: /^Conseil par IA/ }).getByRole("button", { name: "Demander un conseil" })).toBeVisible();
  } finally {
    await pool.query(`UPDATE ai_providers SET categories = $1 WHERE id = 'anthropic'`, [before]);
    await pool.query(`DELETE FROM sport_ai_advice`);
  }
});

test("importer des courses : un fichier .gpx crée la sortie avec sa trace, rejoué il ne double rien, un mauvais fichier dit pourquoi", async () => {
  const start = new Date(Date.now() - 3 * 86_400_000);
  start.setUTCHours(5, 12, 0, 0);
  const before = (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM workouts WHERE source = 'file'`)).rows[0]!.n;

  await page.goto("/sport/course");
  await page.getByRole("link", { name: "Importer des courses" }).click();
  await expect(page.getByRole("heading", { name: "Importer des courses", level: 1 })).toBeVisible();
  const files = page.getByRole("region", { name: /^Fichier d'une sortie/ });
  const picker = files.getByLabel("Fichiers d'activité (.gpx, .tcx, .fit)");
  await picker.setInputFiles([
    { name: "sortie-fictive.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpxTrack(start, 61, { hr: 150 })) },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("bonjour") },
  ]);
  const sent = files.getByRole("list", { name: "Fichiers envoyés" });
  await expect(sent.getByRole("listitem").nth(0)).toContainText(/sortie créée · \d,\d km · trace gardée/);
  await expect(sent.getByRole("listitem").nth(1)).toContainText("Format non reconnu : dépose un fichier .gpx, .tcx ou .fit.");
  await expect(files.getByText("1 importé, 1 refusé.")).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/importer-des-courses.png`, fullPage: true });

  // Rejoué : rien de doublé.
  await picker.setInputFiles([{ name: "sortie-fictive.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpxTrack(start, 61)) }]);
  await expect(sent.getByRole("listitem").nth(0)).toContainText("déjà importée, rien de doublé");
  const after = (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM workouts WHERE source = 'file'`)).rows[0]!.n;
  expect(after).toBe(before + 1);

  // La séance s'ouvre depuis la ligne, et dit d'où elle vient.
  await sent.getByRole("link", { name: "voir la séance" }).click();
  await expect(page.getByText("Fichier importé")).toBeVisible();
  // Sa fiche : l'allure de chaque kilomètre et les zones cardiaques, gardées à l'import (31/12/2026).
  const fileId = (
    await pool.query<{ item_id: string }>(`SELECT item_id FROM workouts WHERE source = 'file' ORDER BY started_at DESC LIMIT 1`)
  ).rows[0]!.item_id;
  await pool.query(`UPDATE workouts SET max_hr = 188 WHERE item_id = $1`, [fileId]);
  await page.goto(`/sport/seances/${fileId}/fiche`);
  const splits = page.getByRole("region", { name: "Allure au kilomètre" });
  await expect(splits.getByRole("row")).toHaveCount(7);
  await expect(splits.getByRole("row").nth(1)).toContainText(/[45]:\d\d \/km/);
  await expect(splits.getByRole("row").nth(1)).toContainText("150 bpm");
  const zones = page.getByRole("list", { name: "Temps passé dans chaque zone cardiaque" });
  // 150 battements pour un maximum de 188 : entre 70 % (132) et 80 % (150)… la tranche 150 à 154 tombe en zone 4.
  await expect(zones.getByRole("listitem").nth(3)).toContainText("100 %");
  await expect(page.getByText("maximum observé : 188 bpm")).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/sport-allure-zones.png`, fullPage: true });
  // Cette sortie fictive ne doit pas compter dans la semaine des parcours suivants (Aujourd'hui, aperçus).
  await pool.query(`UPDATE items SET archived_at = now() WHERE id IN (SELECT item_id FROM workouts WHERE source = 'file')`);
});

test("objectif de course : créé depuis Course en allure par km, inscrit à l'agenda, mails proposés et reliés, temps total au choix", async () => {
  const raceDay = addDays(today, 26);
  await pool.query(`UPDATE sport_settings SET time_display = 'pace'`);
  // Deux mails fictifs dont l'objet cite la course, un troisième sans rapport.
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('e2e-mail-course', 'gmail', 'Gmail course e2e', false, '{"address":"alex@example.test"}')
     ON CONFLICT (id) DO NOTHING`,
  );
  for (const [key, subject] of [
    ["c1", "Confirmation d'inscription — 10 km de Fictiville"],
    ["c2", "10 km de Fictiville : retrait des dossards"],
    ["c3", "Reçu de paiement fictif"],
  ] as const) {
    const item = await createItem(
      pool,
      { kind: "mail", title: subject, source: "e2e-mail-course", externalId: key },
      "connector:e2e-mail-course",
    );
    await pool.query(
      `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, subject, received_at)
       VALUES ($1, 'e2e-mail-course', $2, 'inbox', 'Organisation', 'organisation@course.example.test', $3, now())`,
      [item.id, key, subject],
    );
  }

  await page.goto("/sport/course?vue=objectifs");
  const panel = page.getByRole("region", { name: /^Objectifs de course/ });
  await expect(panel.getByRole("tab", { name: "Allure par km" })).toHaveAttribute("aria-selected", "true");
  await panel.getByRole("button", { name: "+ Objectif" }).click();
  const form = page.getByRole("form", { name: "Nouvel objectif de course" });
  await form.getByLabel("Nom de la course").fill("10 km de Fictiville");
  await form.getByLabel("Date").fill(raceDay);
  await form.getByLabel("Distance (km)").fill("10");
  // Une allure illisible bloque l'envoi et dit comment l'écrire.
  await form.getByLabel("Objectif (facultatif)").fill("vite");
  await expect(form.getByText("Écris l'allure comme 5:12 (minutes et secondes par km).")).toBeVisible();
  await expect(form.getByRole("button", { name: "Créer l'objectif" })).toBeDisabled();
  await form.getByLabel("Objectif (facultatif)").fill("5:12");
  await expect(form.getByText("soit 52 min 00 s sur 10 km")).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/objectif-course-formulaire.png`, fullPage: true });
  await form.getByRole("button", { name: "Créer l'objectif" }).click();

  // La fiche : l'allure d'abord, le jour dans l'agenda, les deux mails proposés.
  await expect(page.getByRole("heading", { name: "10 km de Fictiville", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: /^La course/ }).getByText("5:12 /km · 52 min 00 s")).toBeVisible();
  const agenda = page.getByRole("region", { name: /^Dans l'agenda/ });
  await expect(agenda.getByRole("link", { name: "10 km de Fictiville" })).toHaveAttribute("href", `/agenda?vue=jour&jour=${raceDay}`);
  const mails = page.getByRole("region", { name: /^Mails liés/ });
  const proposed = mails.getByRole("list", { name: "Mails proposés" });
  await expect(proposed.getByRole("listitem")).toHaveCount(2);
  await mails.getByRole("button", { name: "Relier : Confirmation d'inscription — 10 km de Fictiville" }).click();
  await expect(proposed.getByRole("listitem")).toHaveCount(1);
  await expect(mails.getByRole("button", { name: "Détacher : Confirmation d'inscription — 10 km de Fictiville" })).toBeVisible();
  // « Relier un autre mail » : d'autres mots.
  await mails.locator("summary", { hasText: "Relier un autre mail" }).click();
  await mails.getByLabel("Mots de l'objet du mail").fill("paiement");
  await mails.getByRole("button", { name: "Chercher" }).click();
  await expect(mails.getByRole("button", { name: "Relier : Reçu de paiement fictif" })).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/objectif-course-fiche.png`, fullPage: true });

  // Le jour de la course est dans l'agenda, en journée entière.
  const events = await pool.query(
    `SELECT e.all_day FROM calendar_events e JOIN items i ON i.id = e.item_id WHERE i.title = '10 km de Fictiville' AND i.archived_at IS NULL`,
  );
  expect(events.rows).toEqual([{ all_day: true }]);

  // Retiré de l'agenda, puis remis.
  await agenda.getByRole("button", { name: "Retirer de l'agenda" }).click();
  await expect(agenda.getByText("Cette course n'est pas dans l'agenda.")).toBeVisible();
  await agenda.getByRole("button", { name: "L'inscrire à l'agenda" }).click();
  await expect(agenda.getByRole("link", { name: "10 km de Fictiville" })).toBeVisible();

  // Course : « Temps total » retourne la lecture, ici et sur la fiche.
  await page.goto("/sport/course?vue=objectifs");
  await expect(panel.getByText(/objectif 5:12 \/km \(52 min 00 s\)/)).toBeVisible();
  await panel.getByRole("tab", { name: "Temps total" }).click();
  await expect(panel.getByText(/objectif 52 min 00 s \(5:12 \/km\)/)).toBeVisible();
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/objectif-course-liste.png`, fullPage: true });
  await pool.query(`UPDATE sport_settings SET time_display = 'pace'`);
});

test("objectif réussi : SYLAS propose le Hall of Fame ; « Plus tard » retire la proposition, « Ajouter » crée le trophée une fois", async () => {
  const yesterdayDay = addDays(today, -1);
  const goalId = await createGoal(
    pool,
    { kind: "race", title: "5 km de Fictiville", sport: "running", raceOn: yesterdayDay, distanceKm: 5, targetMinutes: 30 },
    "owner",
  );
  const workoutId = await createManualWorkout(
    pool,
    { sport: "running", day: yesterdayDay, time: "12:00", durationMinutes: 26, distanceKm: 5.05 },
    "owner",
  );
  let trophyId: string | null = null;
  try {
    await evaluateGoals(pool, "owner", today);
    await confirmGoalResult(pool, goalId, { seconds: 1560 }, "owner");

    await page.goto("/sport/course");
    const banner = page.getByRole("region", { name: "Objectif réussi" });
    await expect(banner.getByText("en 26 min 00 s, 4 min 00 s sous ton objectif")).toBeVisible();
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/objectif-reussi.png` });

    // « Plus tard » : la proposition part, et ne revient pas à la page suivante ; l'option reste dans la fiche.
    await banner.getByRole("button", { name: /^Plus tard/ }).click();
    await expect(page.getByRole("region", { name: "Objectif réussi" })).toHaveCount(0);
    await page.goto("/sport");
    await expect(page.getByRole("region", { name: "Objectif réussi" })).toHaveCount(0);
    await page.goto(`/sport/objectifs/${goalId}`);
    await expect(page.getByLabel("Inscrire le résultat confirmé au Hall of Fame")).not.toBeChecked();

    // La question reposée : « Ajouter » crée le trophée, une seule fois.
    await pool.query(`UPDATE sport_goals SET hall_declined_at = NULL WHERE item_id = $1`, [goalId]);
    await page.reload();
    await page
      .getByRole("region", { name: "Objectif réussi" })
      .getByRole("button", { name: /^Ajouter au Hall of Fame/ })
      .click();
    await expect(page.getByRole("link", { name: "voir le trophée" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Objectif réussi" })).toHaveCount(0);
    const trophies = await pool.query<{ item_id: string }>(
      `SELECT t.item_id FROM trophies t JOIN items i ON i.id = t.item_id WHERE t.code = $1 AND i.archived_at IS NULL`,
      [`objectif-sport-${goalId}`],
    );
    expect(trophies.rows).toHaveLength(1);
    trophyId = trophies.rows[0]!.item_id;
  } finally {
    // Rien de cet essai ne doit rester pour les parcours suivants (semaine de sport, Hall of Fame).
    if (trophyId) await removeTrophy(pool, trophyId, "owner");
    await removeGoal(pool, goalId, "owner");
    await pool.query(`UPDATE items SET archived_at = now() WHERE id = $1`, [workoutId]);
  }
});

test("course : sous-onglets, meilleurs temps, prévisions par distance, et la fiche d'une sortie en fenêtre avec sa note", async () => {
  const day = (ago: number) => addDays(localDate(), -ago);
  const before = await createManualWorkout(
    pool,
    { sport: "running", activityName: "Sortie fictive d'avant", day: day(9), time: "08:00", durationMinutes: 52, distanceKm: 10 },
    "owner",
  );
  const last = await createManualWorkout(
    pool,
    { sport: "running", activityName: "Sortie fictive récente", day: day(2), time: "08:00", durationMinutes: 50, distanceKm: 10.2 },
    "owner",
  );
  // Tracé inventé, avec des altitudes : la fiche en tire le profil.
  const points = Array.from({ length: 90 }, (_, i) => ({ lat: 50.5 + i * 0.0004, lon: 4.5, ele: 70 + (i % 25), time: null }));
  await saveTrack(pool, keyring, last, points, "file");
  // Le détail gardé à l'import, pour comparer kilomètre par kilomètre : 3 km à 5:00 puis à 5:20 (fictif).
  const timed = (stepSeconds: number) =>
    Array.from({ length: 31 }, (_, i) => ({
      lat: 50.5 + (i * 100) / 111_195,
      lon: 4.5,
      ele: null,
      time: new Date(1_800_000_000_000 + i * stepSeconds * 1000),
    }));
  await saveDetail(pool, keyring, last, timed(30), [], "file");
  await saveDetail(pool, keyring, before, timed(32), [], "file");
  try {
    await page.goto("/sport/course");
    const tabs = page.getByRole("navigation", { name: "Dans Course" });
    await expect(tabs.getByRole("link", { name: "Vue d'ensemble" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("region", { name: /^Tes parcours/ })).toBeVisible();
    await expect(page.getByRole("region", { name: /^Meilleurs temps/ }).getByText("10 km")).toBeVisible();
    // La lecture choisie (allure d'abord, par défaut) vaut aussi pour les meilleurs temps.
    await expect(page.getByRole("region", { name: /^Meilleurs temps/ }).getByText(/^\d:\d\d \/km \(.+ s\)$/)).toBeVisible();
    await expectNoA11yViolations(page);

    await tabs.getByRole("link", { name: "Prévisions" }).click();
    const forecast = page.getByRole("region", { name: /^Prévisions par distance/ });
    await expect(forecast.getByRole("rowheader", { name: "Semi-marathon" })).toBeVisible();
    await expect(forecast.getByRole("row", { name: /Marathon/ }).getByText("Ordre de grandeur")).toBeVisible();
    await expect(forecast.getByText(/formule de Riegel/)).toBeVisible();
    // … et pour les prévisions : l'allure en première colonne, puis le temps total quand Alex le préfère.
    await expect(forecast.getByRole("columnheader").nth(1)).toHaveText("Allure prévue");
    await expect(
      forecast
        .getByRole("row", { name: /Semi-marathon/ })
        .getByRole("cell")
        .first(),
    ).toHaveText(/^\d:\d\d \/km$/);
    await pool.query(`UPDATE sport_settings SET time_display = 'total'`);
    await page.reload();
    await expect(forecast.getByRole("columnheader").nth(1)).toHaveText("Temps prévu");
    await expect(
      forecast
        .getByRole("row", { name: /Semi-marathon/ })
        .getByRole("cell")
        .first(),
    ).toHaveText(/ s$/);
    await pool.query(`UPDATE sport_settings SET time_display = 'pace'`);
    await page.reload();
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES)
      await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/sport-course-previsions.png`, fullPage: true });

    // Sorties : le nom d'une sortie ouvre sa fiche en fenêtre, par-dessus la liste.
    await tabs.getByRole("link", { name: "Sorties" }).click();
    await expect(page).toHaveURL(/vue=sorties$/);
    await page
      .getByRole("region", { name: /^Séances/ })
      .locator(`a[href="/sport/seances/${last}/fiche"]`)
      .click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(sheet.getByText("10,2 km", { exact: true })).toBeVisible();
    await expect(sheet.getByRole("img", { name: /^Profil d'altitude/ })).toBeVisible();
    await expect(sheet.getByText(/de moins au kilomètre/)).toBeVisible();
    await sheet.getByLabel("Ta note sur cette séance").fill("Note fictive : bonnes jambes.");
    await sheet.getByRole("button", { name: "Enregistrer la note" }).click();
    await expect(sheet.getByText("Note enregistrée.")).toBeVisible();
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/sport-course-fiche.png` });
    await sheet.getByRole("button", { name: "Fermer" }).click();
    await expect(page).toHaveURL(/\/sport\/course\?vue=sorties$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // L'adresse ouverte directement : la même fiche, en page, avec la note gardée.
    await page.goto(`/sport/seances/${last}/fiche`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByLabel("Ta note sur cette séance")).toHaveValue("Note fictive : bonnes jambes.");
    await expectNoA11yViolations(page);

    // Comparer avec une séance au choix : la liste des autres sorties, puis les chiffres côte à côte.
    await page.getByRole("link", { name: "Comparer avec une autre séance" }).click();
    await expect(page.getByRole("heading", { name: "Comparer deux séances", level: 1 })).toBeVisible();
    await page.getByRole("list", { name: "Séances à comparer" }).locator(`a[href="/sport/comparer?a=${last}&b=${before}"]`).click();
    const compared = page.getByRole("region", { name: "Comparaison des deux séances" });
    await expect(compared.getByRole("row", { name: /^Allure/ })).toContainText(/\d+ s de moins au km/);
    await expect(compared.getByRole("row", { name: /^Distance/ })).toContainText("+ 0,2 km");
    await expect(page.getByText(/^La première, face à la seconde : \d+ s de moins au kilomètre/)).toBeVisible();
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES)
      await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/sport-comparer.png`, fullPage: true });
    const perKm = page.getByRole("region", { name: "Comparaison kilomètre par kilomètre" });
    await expect(perKm.getByRole("row")).toHaveCount(4);
    await expect(perKm.getByRole("row").nth(1)).toContainText(/5:00 \/km.*5:20 \/km.*20 s de moins/);
    await expect(page.getByText("La première est plus rapide sur 3, sur 3 kilomètres comparés.")).toBeVisible();
    await page.getByRole("link", { name: "Inverser" }).click();
    await expect(compared.getByRole("row", { name: /^Allure/ })).toContainText(/\d+ s de plus au km/);
  } finally {
    // Rien de cet essai ne doit rester pour les parcours suivants (volumes, records).
    await pool.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1::uuid[])`, [[before, last]]);
  }
});

test("plan : la semaine jour par jour, deux couleurs le même jour, la fenêtre d'une séance prévue et « décaler »", async () => {
  const today = localDate();
  // Le premier lundi à venir sans séance déjà prévue : selon le jour de la semaine où l'essai tourne, les parcours
  // d'avant (semaine proposée, conseil) en laissent une le lundi suivant, et ce lundi garderait alors sa couleur
  // « salle » après le décalage.
  const taken = new Set((await listPlannedSessions(pool)).map((p) => localDate(p.start)));
  let monday = addDays(startOfWeek(today), 7);
  while (taken.has(monday)) monday = addDays(monday, 7);
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const writable = (await pool.query(`SELECT 1 FROM calendars WHERE writable AND sync_enabled AND removed_at IS NULL`)).rowCount;
  if (!writable)
    await withTransaction(pool, async (client) => {
      await client.query(
        `INSERT INTO connectors (id, kind, label, enabled) VALUES ('e2e-sport-agenda', 'demo-calendar', 'Agenda sport e2e', false)`,
      );
      await syncCalendarList(
        client,
        "e2e-sport-agenda",
        [{ url: "https://calendrier.example.test/sport/", displayName: "Agenda sport e2e", color: null, ctag: null }],
        { writable: true, actor: "system" },
      );
    });
  const gym = (await planSession(pool, { section: "autres", sport: "strength", date: monday, time: "18:00", durationMinutes: 75 }, "owner"))
    .sessions[0]!.workoutId;
  const run = (await planSession(pool, { section: "course", date: monday, time: "07:00", durationMinutes: 40 }, "owner")).sessions[0]!
    .workoutId;
  try {
    await page.goto(`/sport/plan?semaine=${monday}`);
    await expect(page.getByRole("heading", { name: "Plan d'entraînement", level: 1 })).toBeVisible();
    const week = page.getByRole("region", { name: /^Semaine du/ });
    await expect(week.getByText("Au programme")).toBeVisible();
    const first = week.locator(".week-plan-day").first();
    // Course le matin, salle le soir : le lundi porte les deux couleurs, et chaque séance dit ce qu'elle est.
    await expect(first.locator(".week-plan-stripe")).toHaveAttribute("data-a", "course");
    await expect(first.locator(".week-plan-stripe")).toHaveAttribute("data-b", "salle");
    await expect(first.locator(`a[href="/sport/plan/seance/${run}"]`)).toContainText("prévue");
    await expect(page.getByRole("region", { name: /^Conseil de la semaine/ })).toContainText("les règles calculées dans SYLAS");
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES)
      await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/sport-plan-semaine.png`, fullPage: true });

    // La séance prévue s'ouvre en fenêtre : son rendez-vous, et l'autre séance du jour.
    await first.locator(`a[href="/sport/plan/seance/${gym}"]`).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(sheet.getByText("Rendez-vous", { exact: true })).toBeVisible();
    await expect(sheet.getByText("1 h 15", { exact: true })).toBeVisible();
    await expect(sheet.getByRole("list", { name: "Autres séances du même jour" })).toContainText("07:00");
    await expect(sheet.getByRole("link", { name: "Ouvrir dans l'agenda" })).toBeVisible();
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/sport-plan-seance.png` });

    // Décaler : la séance et son rendez-vous changent de jour, à la même heure ; la fenêtre se ferme sur le plan à jour.
    await sheet
      .getByRole("button", { name: /^Décaler à / })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/sport/plan\\?semaine=${monday}$`));
    const moved = (await listPlannedSessions(pool)).find((p) => p.workoutId === gym)!;
    expect(localDate(moved.start)).not.toBe(monday);
    expect(moved.start.toISOString().slice(14, 16)).toBe("00");
    await expect(week.locator(".week-plan-day").first().locator(`a[href="/sport/plan/seance/${gym}"]`)).toHaveCount(0);
    await expect(week.locator(".week-plan-day").first().locator(".week-plan-stripe")).toHaveAttribute("data-b", "course");

    // L'adresse ouverte directement : la même fiche, en page.
    await page.goto(`/sport/plan/seance/${gym}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Plan de la semaine", exact: true })).toBeVisible();
    await expectNoA11yViolations(page);
  } finally {
    // Rien de cet essai ne doit rester pour les parcours suivants (agenda, semaine de sport).
    for (const id of [gym, run]) await cancelPlannedSession(pool, id, {}, "owner").catch(() => undefined);
  }
});
