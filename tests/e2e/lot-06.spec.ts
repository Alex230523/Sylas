import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { createItem } from "../../src/lib/items/items";
import { createLogger } from "../../src/lib/logger";
import { addDays, localDate } from "../../src/lib/time";
import { readBookings, trophySweep } from "../../src/automations/memory-reminders";
import { immichConnector } from "../../src/connectors/immich";
import { IMMICH_CONNECTOR_ID } from "../../src/connectors/photos-accounts";
import { runConnectorSync } from "../../src/connectors/runner";
import { getConnector } from "../../src/connectors/store";
import { queueBookingRead } from "../../src/domains/halloffame/bookings";
import { createTrip } from "../../src/domains/travel/trips";
import { runAction } from "../../src/actions/run";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_FAKE_AI_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { FakeAnthropicRemote, reply } from "../support/fake-anthropic";
import { FAKE_IMMICH_KEY, FakeImmich } from "../support/fake-immich";
import { expectNoA11yViolations } from "./a11y";
import { openOnly } from "./fenetres";

/**
 * Parcours du lot 6 (mémoire de vie) : un voyage préparé (checklist,
 * itinéraire, carnet) ; un billet qui rejoint seul le voyage de ses dates ;
 * la bucket list, un trophée gagné et un trophée à soi ; un objectif de
 * l'année, la frise et le récap avec son cadre ; Immich branché à un faux
 * serveur, les photos d'un voyage passé et leurs vignettes ; la carte sans
 * fond posé ; enfin un mail de réservation lu par Claude (faux serveur) et
 * rangé d'un clic. Le connecteur et les règles sont le travail du worker :
 * le test les joue avec le vrai code. Données fictives.
 */
const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
const today = localDate();
const year = Number(today.slice(0, 4));
const ai = new FakeAnthropicRemote(E2E_FAKE_AI_URL);
const logger = createLogger("error", {}, () => {});

test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let immich: FakeImmich;
let tripUrl = "";

/** Ouvre un bloc repliable (<details>) d'après son résumé, s'il est fermé. */
async function openDetails(summary: string) {
  const details = page.locator("details", { has: page.locator("summary", { hasText: summary }) }).first();
  if (!(await details.evaluate((d) => (d as HTMLDetailsElement).open))) await details.locator("summary").click();
  return details;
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
  immich = await new FakeImmich().start();
});

test.afterAll(async () => {
  await immich?.stop();
  await pool?.end();
  await page?.context().close();
});

test("voyage : préparé avec sa checklist, son itinéraire et son carnet", async () => {
  await page.goto("/voyages");
  await expect(page.getByRole("heading", { name: "Voyages", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);
  await openOnly(page, "Nouveau voyage");
  await page.getByLabel("Nom du voyage").fill("Porto (e2e)");
  await page.getByLabel("Premier jour").fill(addDays(today, 30));
  await page.getByLabel("Dernier jour").fill(addDays(today, 34));
  await page.getByLabel("Budget en euros (facultatif)").fill("800");
  await page.getByRole("button", { name: "Créer le voyage" }).click();
  await page.waitForURL(/\/voyages\/[0-9a-f-]{36}$/);
  tripUrl = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { name: "Porto (e2e)", level: 1 })).toBeVisible();
  const checklist = page.getByRole("region", { name: /Checklist/ });
  await expect(checklist.getByRole("link", { name: "Vérifier la validité des papiers d'identité — Porto (e2e)" })).toBeVisible();
  await expect(checklist.getByText("6 à faire")).toBeVisible();

  const add = await openDetails("Ajouter une étape");
  // Un autre parcours (l'atlas) peut avoir déjà créé des lieux : le formulaire s'ouvre alors sur « Un lieu connu ».
  await add.getByLabel("Un nouveau lieu").check();
  await add.getByLabel("Nom du lieu").fill("Porto");
  await add.getByLabel("Pays").selectOption("PT");
  await add.getByLabel(/Coordonnées/).fill("41.15, -8.61");
  await add.getByLabel("Arrivée").fill(addDays(today, 30));
  await add.getByRole("button", { name: "Ajouter l'étape" }).click();
  await expect(page.getByText("Étape ajoutée.")).toBeVisible();
  const itinerary = page.getByRole("region", { name: /Itinéraire/ });
  await expect(itinerary.getByText("1. Porto")).toBeVisible();

  await page.getByRole("textbox", { name: "Carnet de voyage" }).fill("Je pars voir les azulejos et le Douro.");
  await page.getByRole("button", { name: "Enregistrer le carnet" }).click();
  await expect(page.getByText("Carnet enregistré.")).toBeVisible();
  await expect(page.getByRole("region", { name: /Carnet de voyage/ }).getByText("Écrit")).toBeVisible();
  await expectNoA11yViolations(page);

  // Maquette Voyages (31/12/2026) : la barre de préparation du voyage, et « à préparer » pour le prochain départ.
  await page.goto("/voyages");
  const upcomingTrips = page.getByRole("region", { name: /^À venir/ });
  await expect(upcomingTrips.getByRole("img", { name: "Préparation de Porto (e2e) : 0 sur 6" })).toBeVisible();
  await expect(upcomingTrips.getByText("0 / 6 prêt")).toBeVisible();
  const toPrepare = page.getByRole("region", { name: /^Porto \(e2e\) · à préparer/ });
  await expect(toPrepare.getByRole("listitem")).toHaveCount(6);
  await expect(toPrepare.getByText("Vérifier la validité des papiers d'identité — Porto (e2e)")).toBeVisible();
  await expect(toPrepare.getByRole("link", { name: "Ouvrir" })).toHaveAttribute("href", `${tripUrl}#checklist`);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/voyages-preparation.png`, fullPage: true });
});

test("billets, bucket list et trophées", async () => {
  await page.goto("/hall-of-fame/billets");
  await expect(page.getByRole("heading", { name: "Billets", level: 1 })).toBeVisible();
  const form = await openOnly(page, "Ranger un billet");
  await form.getByLabel("Billet").fill("Concert à la Casa da Música (e2e)");
  await form.getByLabel("Sorte").selectOption("concert");
  await form.getByLabel("Jour").fill(addDays(today, 32));
  await form.getByLabel("Heure (facultatif)").fill("21:00");
  await form.getByLabel("Ville", { exact: true }).fill("Porto");
  await form.getByLabel("Pays").selectOption("PT");
  await form.getByRole("button", { name: "Ranger le billet" }).click();
  await expect(page.getByText("Billet rangé.")).toBeVisible();
  const upcoming = page.getByRole("region", { name: /À venir/ });
  // Le billet a rejoint seul le voyage de ses dates.
  await expect(upcoming.getByRole("link", { name: "Porto (e2e)" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.goto(tripUrl);
  await expect(
    page.getByRole("region", { name: /Billets et réservations/ }).getByRole("link", { name: "Concert à la Casa da Música (e2e)" }),
  ).toBeVisible();

  await page.goto("/hall-of-fame/bucket-list");
  await page.getByLabel("Nouvelle ligne").fill("Voir une aurore boréale (e2e)");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByText("Ligne ajoutée.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Voir une aurore boréale (e2e)" }).check();
  await expect(page.getByRole("region", { name: /Vécu/ }).getByRole("checkbox", { name: "Voir une aurore boréale (e2e)" })).toBeChecked();
  await expectNoA11yViolations(page);

  // La règle « Trophées automatiques » (worker) en fait un trophée.
  await trophySweep(pool, "automation:trophees-automatiques", today, false);
  await page.goto("/hall-of-fame");
  await expect(page.getByRole("heading", { name: "Hall of Fame", level: 1 })).toBeVisible();
  await expect(page.getByText("Bucket list : Voir une aurore boréale (e2e)", { exact: true })).toBeVisible();
  const own = await openOnly(page, "Ajouter un trophée");
  await own.getByLabel("Trophée").fill("Permis de conduire (e2e)");
  await own.getByRole("button", { name: "Ajouter le trophée" }).click();
  await expect(page.getByText("Trophée ajouté.")).toBeVisible();
  await expect(page.getByRole("region", { name: /^Trophées/ }).getByText("Permis de conduire (e2e)", { exact: true })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("objectif de l'année, frise de vie et récap avec son cadre", async () => {
  // Une ancre qui vise un bloc resté dans la page (la liste des rendez-vous) n'ouvre aucune fenêtre.
  await page.goto("/sante/dossier#rendez-vous");
  await expect(page.getByRole("heading", { name: "Dossier médical", level: 1 })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Un lien d'une autre page vise le formulaire par son ancre : la fenêtre s'ouvre toute seule.
  await page.goto("/hall-of-fame/objectifs#ajouter");
  await expect(page.getByRole("dialog", { name: "Nouvel objectif" })).toBeVisible();
  await page.getByLabel("Objectif", { exact: true }).fill("Cocher une ligne de la bucket list (e2e)");
  await page.getByLabel("Mesure").selectOption("bucket");
  await page.getByLabel("Cible").fill("1");
  await page.getByRole("button", { name: "Ajouter l'objectif" }).click();
  await expect(page.getByText("Objectif ajouté.")).toBeVisible();
  await expect(page.getByText(/^1 sur 1 lignes · 100 %$/)).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/hall-of-fame/frise");
  await expect(page.getByRole("heading", { name: "Frise de vie", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Bucket list : Voir une aurore boréale (e2e)" })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/hall-of-fame/recap");
  await expect(page.getByRole("heading", { name: `Récap ${year}`, level: 1 })).toBeVisible();
  await page.getByRole("button", { name: `Calculer le récap de ${year}` }).click();
  await expect(page.getByText("Récap calculé.")).toBeVisible();
  await page.getByLabel(/Texte à graver/).fill(`${year}\nPorto\nUne aurore boréale`);
  await page.getByRole("button", { name: "Enregistrer le texte" }).click();
  await expect(page.getByText("Texte du cadre enregistré.")).toBeVisible();
  await expect(page.getByLabel(`Texte du cadre ${year}`)).toContainText("Une aurore boréale");
  await expectNoA11yViolations(page);
});

test("Immich : branché, photos d'un voyage passé et leurs vignettes ; la carte", async () => {
  // Une clé d'API est un secret : connexion de moins de 10 minutes, comme après Face ID.
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.goto("/reglages/photos");
  await expect(page.getByRole("heading", { name: "Photos et carte", level: 1 })).toBeVisible();
  await page.getByLabel("Adresse d'Immich sur le NAS").fill(immich.url);
  await page.getByLabel("Clé d'API (asset.read et asset.view)").fill(FAKE_IMMICH_KEY);
  await page.getByRole("button", { name: "Brancher Immich" }).click();
  await expect(page.getByText(/^Immich 3\.4\.0 branché/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Débrancher Immich" })).toBeVisible();
  await expectNoA11yViolations(page);

  const start = addDays(today, -40);
  const trip = await createTrip(pool, { title: "Lisbonne (e2e)", startsOn: start, endsOn: addDays(start, 3) }, "owner", today);
  const asset = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  immich.assets = [
    {
      id: asset(1),
      takenAt: `${start}T10:00:00Z`,
      localDateTime: `${start}T11:00:00`,
      latitude: 38.7139,
      longitude: -9.1394,
      city: "Lisbon",
      state: "Lisbon",
      country: "Portugal",
      favorite: true,
    },
    {
      id: asset(2),
      takenAt: `${addDays(start, 1)}T15:00:00Z`,
      localDateTime: `${addDays(start, 1)}T16:00:00`,
      latitude: 38.6916,
      longitude: -9.2159,
      city: "Lisbon",
      state: "Lisbon",
      country: "Portugal",
    },
    // Le lendemain du retour, toujours à Lisbonne : comptée au bord des dates, pas rangée d'office.
    {
      id: asset(3),
      takenAt: `${addDays(start, 4)}T08:00:00Z`,
      localDateTime: `${addDays(start, 4)}T09:00:00`,
      latitude: 38.7071,
      longitude: -9.1355,
      city: "Lisbon",
      state: "Lisbon",
      country: "Portugal",
    },
  ];
  const connector = (await getConnector(pool, IMMICH_CONNECTOR_ID))!;
  expect((await runConnectorSync(pool, keyring, connector, immichConnector(), logger, "manual")).status).toBe("ok");

  await page.goto(`/voyages/${trip}`);
  const photos = page.getByRole("region", { name: /^Photos/ });
  await expect(photos.getByRole("img")).toHaveCount(2);
  // La vignette passe par SYLAS (la clé d'Immich ne quitte pas le serveur) et s'affiche.
  await expect(photos.getByRole("img").first()).toHaveJSProperty("naturalWidth", 2);
  await expect(page.getByRole("img", { name: "Photo de couverture du voyage « Lisbonne (e2e) »" })).toBeVisible();
  await expect(page.getByRole("region", { name: /Itinéraire/ }).getByText("1. Lisbon")).toBeVisible();
  await expect(photos.getByText(/1 photo du lendemain du retour/)).toBeVisible();
  await expectNoA11yViolations(page);
  await photos.getByRole("button", { name: /^Finir le voyage le / }).click();
  await expect(photos.getByText(/Dates élargies/)).toBeVisible();
  expect((await runConnectorSync(pool, keyring, connector, immichConnector(), logger, "manual")).status).toBe("ok");
  await page.reload();
  await expect(photos.getByRole("img")).toHaveCount(3);
  await expect(photos.getByText(/lendemain du retour/)).toHaveCount(0);

  if (process.env.SYLAS_E2E_MAP_DIR) {
    // Fond de carte posé : MapLibre lit le PMTiles par morceaux (206), avec les icônes du thème, et pose les pins.
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const tiles = page.waitForResponse((r) => r.url().endsWith("/api/carte/monde.pmtiles") && r.status() === 206);
    const sprite = page.waitForResponse((r) => r.url().includes("/api/carte/sprites/v4/dark") && r.status() === 200);
    await page.goto("/voyages/carte");
    await Promise.all([tiles, sprite]);
    const map = page.getByRole("region", { name: "Carte des lieux visités et prévus" });
    await expect(map.locator("canvas")).toBeVisible();
    await expect(map.getByRole("button", { name: "Lisbon", exact: true })).toBeVisible();
    await expect(map.getByRole("button", { name: "Porto (prévu)" })).toBeVisible();
    await map.getByRole("button", { name: "Lisbon", exact: true }).click();
    await expect(page.getByRole("link", { name: "Ouvrir" })).toHaveAttribute("href", `/voyages/${trip}`);
    expect(errors).toEqual([]);
  } else {
    await page.goto("/voyages/carte");
    await expect(page.getByText(/Le fond de carte n'est pas encore posé/)).toBeVisible();
  }
  const visited = page.getByRole("region", { name: /Lieux visités/ });
  await expect(visited.getByRole("cell", { name: "Lisbon", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: /Pays visités/ }).getByText("Portugal")).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/voyages/lieux");
  await expect(page.getByRole("heading", { name: "Lieux", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("bilan de l'année : la photo de couverture vient d'un voyage, se choisit, et ne part pas dans le partage", async () => {
  // Suite du test précédent : Immich est branché au faux serveur et « Lisbonne (e2e) » a sa couverture.
  const year = addDays(today, -40).slice(0, 4);
  await page.goto(`/voyages/bilan?annee=${year}`);
  const cover = page.locator("#couverture");
  await expect(cover.getByRole("img", { name: "Photo de couverture : Lisbonne (e2e)" })).toHaveJSProperty("naturalWidth", 2);
  await expect(cover).toContainText("choix automatique");
  await expectNoA11yViolations(page);

  // La vidéo ouvre sur la photo : une diapositive de plus que sans elle, et l'enregistrement le confirme.
  const record = page.getByRole("button", { name: /^Enregistrer la vidéo \((\d+) s\)$/ });
  const withPhoto = Number((await record.textContent())!.match(/\((\d+) s\)/)![1]);
  const download = page.waitForEvent("download", { timeout: 120_000 });
  await record.click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(new RegExp(`^sylas-bilan-${year}\\.(webm|mp4)$`));
  await file.saveAs("test-results/bilan-avec-photo.video");
  await expect(page.locator('[data-video-opened="photo"]')).toHaveCount(1);

  const settings = page.locator("#reglages");
  await expect(settings.getByLabel("Photo de couverture").locator("option")).toHaveText([
    /^Automatique/,
    "Aucune",
    "Celle du voyage « Lisbonne (e2e) »",
  ]);
  // Le voyage choisi à la main : la mention « automatique » disparaît.
  await settings.getByLabel("Photo de couverture").selectOption({ label: "Celle du voyage « Lisbonne (e2e) »" });
  await settings.getByRole("button", { name: "Enregistrer mes choix" }).click();
  await expect(settings.getByText(/^Bilan réglé/)).toBeVisible();
  await expect(cover).toBeVisible();
  await expect(cover).not.toContainText("choix automatique");

  // L'aperçu de partage n'a ni photo ni nom de voyage en couverture.
  await page.goto(`/voyages/bilan?annee=${year}&partage=1`);
  await expect(page.locator("#couverture")).toHaveCount(0);

  await page.goto(`/voyages/bilan?annee=${year}`);
  await settings.getByLabel("Photo de couverture").selectOption("none");
  await settings.getByRole("button", { name: "Enregistrer mes choix" }).click();
  await expect(page.locator("#couverture")).toHaveCount(0);
  // Sans couverture, la vidéo perd sa diapositive de photo (trois secondes et demie).
  await expect(record).toHaveText(new RegExp(`\\((${withPhoto - 3}|${withPhoto - 4}) s\\)`));
  // On rend le bilan à son réglage d'origine pour les spécifications suivantes.
  await settings.getByLabel("Photo de couverture").selectOption("auto");
  await settings.getByRole("button", { name: "Enregistrer mes choix" }).click();
  await expect(page.locator("#couverture")).toBeVisible();
});

test("réservation : un mail de billet lu par Claude, rangé d'un clic", async () => {
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mail-e2e-billets', 'gmail', 'Gmail (e2e)', false, '{"address":"alex@example.test","provider":"google"}')
     ON CONFLICT (id) DO NOTHING`,
  );
  const departure = addDays(today, 60);
  const mail = await createItem(
    pool,
    { kind: "mail", title: "Votre billet de train", contextId: "perso", source: "mail-e2e-billets", externalId: "billet-e2e-1" },
    "connector:mail-e2e-billets",
  );
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, subject, body_text, received_at)
     VALUES ($1, 'mail-e2e-billets', 'billet-e2e-1', 'inbox', 'Rail fictif', 'billets@rail.example.test', 'Votre billet de train', $2, now())`,
    [mail.id, `Bruxelles-Midi → Amsterdam le ${departure} à 08:52. Total 49,00 EUR.`],
  );
  await pool.query(`INSERT INTO mail_triage (item_id, status, type, urgency, method) VALUES ($1, 'done', 'billet', 1, 'ai')`, [mail.id]);
  await queueBookingRead(pool, mail.id);
  await ai.queue(
    reply.json({
      isBooking: true,
      category: "train",
      title: "Train Bruxelles → Amsterdam",
      venue: "Bruxelles-Midi",
      city: "Amsterdam",
      country: "Netherlands",
      destination: "Amsterdam",
      startsOn: departure,
      startsTime: "08:52",
      endsOn: "",
      endsTime: "",
      price: 49,
      currency: "EUR",
    }),
  );
  const run = await readBookings(
    pool,
    { keyring, env: { SYLAS_ANTHROPIC_BASE_URL: E2E_FAKE_AI_URL } },
    "automation:reservation-rangee",
    false,
  );
  expect(run.proposed).toEqual([mail.id]);

  await page.goto("/assistant");
  const card = page.locator(".proposal", { hasText: "Ranger le billet « Train Bruxelles → Amsterdam »" });
  await expect(card).toBeVisible();
  await expectNoA11yViolations(page);
  await card.getByRole("button", { name: /^Valider/ }).click();
  // La carte passe « validée » puis quitte la liste au rafraîchissement : on attend le fait, en base.
  await expect
    .poll(async () => (await pool.query<{ status: string }>(`SELECT status FROM ai_proposals WHERE kind = 'file_booking'`)).rows[0]?.status)
    .toBe("accepted");

  await page.goto("/hall-of-fame/billets");
  const ticket = page.getByRole("region", { name: /À venir/ }).locator("li", { hasText: "Train Bruxelles → Amsterdam" });
  await expect(ticket.getByRole("link", { name: "mail d'origine" })).toBeVisible();
  await expect(ticket).toContainText("Amsterdam, Pays-Bas");
});

test("fiche d'un lieu : la couverture est une photo prise sur place", async () => {
  // Immich est branché au faux serveur depuis le test des photos ; « Lisbon » est né de ces photos.
  const lisbon = (
    await pool.query<{ id: string }>(
      `SELECT p.item_id::text AS id FROM places p JOIN items i ON i.id = p.item_id WHERE i.title = 'Lisbon' AND i.archived_at IS NULL`,
    )
  ).rows[0]!.id;
  await page.goto(`/voyages/lieux/${lisbon}`);
  await expect(page.getByRole("heading", { name: "Lisbon", level: 1 })).toBeVisible();
  const cover = page.locator("#couverture");
  // L'image passe par SYLAS et s'affiche ; la favorite a été choisie.
  await expect(cover.getByRole("img", { name: "Photo prise à Lisbon" })).toHaveJSProperty("naturalWidth", 2);
  await expect(cover).toContainText(/3 photos prises ici \(à moins de 10 km\)/);
  await expect(cover).toContainText("c'est une favorite");
  await expect(cover.getByRole("link", { name: "Lisbonne (e2e)" })).toBeVisible();
  await expectNoA11yViolations(page);

  // Choisir une autre photo prise ici : elle devient la couverture, et la fiche dit que c'est un choix.
  const coverSrc = () => cover.getByRole("img", { name: "Photo prise à Lisbon" }).getAttribute("src");
  const automatic = await coverSrc();
  await cover.getByText("Choisir la couverture").click();
  const gallery = cover.getByRole("list", { name: "Photos prises à Lisbon" });
  await expect(gallery.getByRole("button")).toHaveCount(3);
  await expect(gallery.getByRole("button", { pressed: true })).toHaveCount(1);
  await expect(gallery.getByRole("img").first()).toHaveJSProperty("naturalWidth", 2);
  await expectNoA11yViolations(page);
  await gallery.getByRole("button", { pressed: false }).first().click();
  await expect(cover).toContainText("tu l'as choisie");
  expect(await coverSrc()).not.toBe(automatic);
  await expect(cover.getByText("Cette couverture est ton choix.")).toBeVisible();

  // Revenir au choix automatique : la favorite reprend.
  await cover.getByRole("button", { name: "Revenir au choix automatique" }).click();
  await expect(cover).not.toContainText("tu l'as choisie");
  await expect.poll(coverSrc).toBe(automatic);
  await expect(cover.getByRole("button", { name: "Revenir au choix automatique" })).toHaveCount(0);
});

test("trains : un trajet habituel, ses prochains trains ici et dans Aujourd'hui (lot 20)", async () => {
  await page.goto("/voyages");
  const trains = page.getByRole("region", { name: /Trains \(SNCB\)/ });
  await expect(trains.getByText("Aucun trajet habituel.", { exact: false })).toBeVisible();
  // Le nom tapé sans accent est retrouvé dans la liste des gares d'iRail.
  await trains.getByLabel("Départ", { exact: true }).fill("gare-temoin nord");
  await trains.getByLabel("Arrivée").fill("Gare-Témoin Sud");
  await trains.getByLabel("Nom (facultatif)").fill("Boulot (e2e)");
  await trains.getByRole("button", { name: "Ajouter le trajet" }).click();
  const board = trains.getByRole("list", { name: "Prochains trains Gare-Témoin Nord → Gare-Témoin Sud" });
  await expect(board.getByRole("listitem")).toHaveCount(3);
  await expect(board.getByText("Supprimé")).toBeVisible();
  await expect(board.getByText(/voie 3 · 42 min · direct · IC 1832/).first()).toBeVisible();
  await expect(trains.getByRole("link", { name: "Travaux entre Gare-Témoin Sud et Halte d'Essai" })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/");
  const todayPanel = page.getByRole("region", { name: /Prochains trains/ });
  // Plan unique 09 : les trains se replient sur Aujourd'hui ; un clic sur le titre les ouvre.
  await todayPanel.getByText("Prochains trains", { exact: true }).click();
  await expect(todayPanel.getByText("Boulot (e2e) · Gare-Témoin Nord → Gare-Témoin Sud")).toBeVisible();
  await expect(todayPanel.getByRole("list", { name: /Prochains trains Gare-Témoin Nord/ }).getByRole("listitem")).toHaveCount(2);

  await page.goto("/voyages");
  await trains.getByRole("button", { name: "Retirer le trajet Gare-Témoin Nord → Gare-Témoin Sud" }).click();
  await expect(trains.getByText("Aucun trajet habituel.", { exact: false })).toBeVisible();

  // Trains vers un rendez-vous : la gare de départ, puis un rendez-vous dont le lieu est une autre gare.
  await trains.getByLabel("Gare de départ habituelle").fill("Gare-Temoin Nord");
  await trains.getByRole("button", { name: "Enregistrer" }).click();
  await expect(trains.getByText("Gare de départ enregistrée.")).toBeVisible();
  const calendarId = (
    await pool.query<{ id: string }>(`SELECT id FROM calendars WHERE writable AND removed_at IS NULL ORDER BY display_name LIMIT 1`)
  ).rows[0]!.id;
  const start = new Date(Date.now() + 3 * 3_600_000);
  const hhmm = (d: Date) =>
    new Intl.DateTimeFormat("fr-BE", { timeZone: "Europe/Brussels", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  const { id: eventId } = await runAction(pool, { kind: "owner" }, "calendar.event.create", {
    calendarId,
    title: "Réunion au sud (e2e)",
    location: "Gare-Témoin Sud",
    startDate: localDate(start),
    startTime: hhmm(start),
    // Le jour de fin aussi : lancé après 20 h, le rendez-vous finit le lendemain.
    endDate: localDate(new Date(start.getTime() + 3_600_000)),
    endTime: hhmm(new Date(start.getTime() + 3_600_000)),
  });
  await page.goto("/");
  await page
    .getByRole("region", { name: /Prochains trains/ })
    .getByText("Prochains trains", { exact: true })
    .click();
  const appointments = page.getByRole("region", { name: /Prochains trains/ }).getByRole("list", { name: "Trains vers tes rendez-vous" });
  await expect(appointments.getByText(/^Pour Réunion au sud \(e2e\) · Gare-Témoin Sud/)).toBeVisible();
  await expect(appointments.getByRole("list", { name: "Trains pour Réunion au sud (e2e)" }).getByRole("listitem")).toHaveCount(2);
  // Le ruban collé en haut recouvre, pendant le défilement, ce qui passe dessous : axe y voit une cible masquée.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);
  await runAction(pool, { kind: "owner" }, "calendar.event.delete", { id: eventId });
});
