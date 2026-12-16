import { expect, test, type Page } from "@playwright/test";
import { createLocalEvent } from "../../src/domains/calendar/events";
import { addBucketItem } from "../../src/domains/halloffame/bucket";
import { createBook } from "../../src/domains/inventory/books";
import { createWish } from "../../src/domains/inventory/wishes";
import { ingestPlayback } from "../../src/domains/streameo/watch";
import { addStop, createTrip } from "../../src/domains/travel/trips";
import { createPool, type Pool } from "../../src/lib/db";
import { addDays, localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { FakeHomeAssistant } from "../support/fake-home-assistant";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 16 (proches, ADR 0046) : Alex invite Camille avec la
 * Maison en écriture ; le lien n'est montré qu'une fois. Camille crée son
 * compte depuis ce lien, arrive sur sa page Sécurité, et ne voit rien d'autre :
 * le cockpit la renvoie vers ses espaces, les API d'Alex lui répondent 403, et
 * le lien ne sert plus. Alex lui ouvre les Livres ; une fois sa sécurité
 * complète, Camille parcourt la bibliothèque et demande un livre, qui devient
 * une tâche pour Alex ; Alex partage son agenda, et Camille y voit un
 * événement commun, sans ses notes ; dans la Maison, elle allume une lampe,
 * sans jamais voir la serrure, l'alarme ni les scènes ; dans Streameo, elle
 * retrouve la reprise de son profil et en oublie une lecture ; dans Vacances,
 * elle voit le voyage partagé et y ajoute une chose à préparer, qu'elle coche. Alex retire enfin son accès : la session de Camille ne
 * vaut plus rien.
 *
 * La passkey et le TOTP de Camille sont posés en base (le geste lui-même est
 * celui d'Alex, testé par le socle).
 *
 * Les gestes d'Alex demandent une connexion de moins de 10 minutes : le test
 * la « reconfirme » en rajeunissant sa session en base (comme lot-03).
 */
test.describe.configure({ mode: "serial" });

let owner: Page;
let camille: Page;
let pool: Pool;
let link = "";
let bookId = "";
let wishId = "";
let ha: FakeHomeAssistant;
let previousHomeUrl: string | null = null;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  owner = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  bookId = (await createBook(pool, { title: "Roman partagé (e2e-16)", authors: ["Autrice Fictive"], status: "read" }, "owner")).id;
  wishId = await createWish(pool, { name: "Casque fictif (e2e-16)", priority: "high", price: 80 }, "owner");
  await addBucketItem(pool, "Aurore boréale (e2e-16)", "owner");
  const calendarId = (await pool.query<{ id: string }>(`SELECT id FROM calendars WHERE display_name = 'Agenda e2e'`)).rows[0]!.id;
  await createLocalEvent(
    pool,
    {
      calendarId,
      title: "Pique-nique commun (e2e-16)",
      notes: "Note privée (e2e-16)",
      location: "Parc fictif",
      startDate: addDays(localDate(), 2),
      startTime: "12:00",
      endTime: "14:00",
    },
    "owner",
  );
  const film = { id: "film-e2e-16", kind: "movie", title: "Film partagé (e2e-16)", durationSeconds: 6000 };
  await ingestPlayback(
    pool,
    {
      events: [
        {
          id: "e2e-16-lecture",
          type: "progress",
          at: new Date(Date.now() - 30 * 60_000).toISOString(),
          profile: { id: "p-e2e-camille", name: "Profil Camille (e2e-16)" },
          media: film,
          positionSeconds: 1800,
        },
      ],
    },
    "connector:streameo",
  );
  const tripId = await createTrip(
    pool,
    { title: "Voyage commun (e2e-16)", destination: "Porto", startsOn: addDays(localDate(), 30), endsOn: addDays(localDate(), 34) },
    "owner",
  );
  await addStop(pool, tripId, { place: { name: "Porto (e2e-16)", countryCode: "pt" } }, "owner");
  // La maison reliée au lot 9 pointe vers un faux Home Assistant arrêté depuis : on en relance un.
  ha = await new FakeHomeAssistant().start();
  previousHomeUrl =
    (await pool.query<{ url: string }>(`SELECT config->>'baseUrl' AS url FROM connectors WHERE id = 'home-assistant'`)).rows[0]?.url ??
    null;
  await pool.query(`UPDATE connectors SET config = jsonb_set(config, '{baseUrl}', to_jsonb($1::text)) WHERE id = 'home-assistant'`, [
    ha.url,
  ]);
  const memberContext = await browser.newContext({ baseURL: E2E_BASE_URL, locale: "fr-BE", timezoneId: "Europe/Brussels" });
  camille = await memberContext.newPage();
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM "user" WHERE role = 'member'`);
  await pool?.query(`DELETE FROM member_invitations`);
  await pool?.query(`UPDATE calendars SET shared_with_members = false`);
  await pool?.query(`DELETE FROM media_profiles WHERE id = 'p-e2e-camille'`);
  if (previousHomeUrl)
    await pool?.query(`UPDATE connectors SET config = jsonb_set(config, '{baseUrl}', to_jsonb($1::text)) WHERE id = 'home-assistant'`, [
      previousHomeUrl,
    ]);
  await ha?.stop();
  await pool?.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-16)%' AND archived_at IS NULL`);
  await camille?.context().close();
  await pool?.end();
  await owner?.context().close();
});

test("Alex invite un proche : le lien n'est montré qu'une fois", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await owner.goto("/reglages/proches");
  await expect(owner.getByRole("heading", { level: 1, name: "Proches" })).toBeVisible();
  // Sans connexion récente, la page demande de confirmer son identité.
  await expect(owner.getByRole("heading", { name: "Confirmer ton identité" })).toBeVisible();
  await pool.query(`UPDATE "session" SET "createdAt" = now() WHERE "userId" IN (SELECT id FROM "user" WHERE role = 'owner')`);
  await owner.reload();
  await expect(owner.getByRole("heading", { name: "Confirmer ton identité" })).toBeHidden();
  await expectNoA11yViolations(owner);

  const form = owner.getByRole("form", { name: "Inviter un proche" });
  await form.getByLabel("Prénom du proche").fill("Camille");
  await form.getByLabel(/^Maison/).selectOption("write");
  await form.getByLabel(/^Calendrier/).selectOption("read");
  await form.getByRole("button", { name: "Créer le lien d'invitation" }).click();
  const shown = owner.locator("code.token");
  await expect(shown).toContainText("/invitation/sylas_inv_");
  link = (await shown.textContent())!.trim();
  await expect(owner.getByRole("list", { name: "Invitations en attente" })).toContainText("Camille");
  await owner.getByRole("button", { name: "J'ai envoyé le lien" }).click();
  await expect(owner.locator("code.token")).toHaveCount(0);
});

test("Camille crée son compte depuis le lien, puis ne voit que ses espaces", async () => {
  await camille.goto(new URL(link).pathname);
  await expect(camille.getByText("Bienvenue, Camille.")).toContainText("Maison, Calendrier");
  await expectNoA11yViolations(camille);
  await camille.getByLabel("Email").fill("camille@example.test");
  await camille.getByLabel("Mot de passe (12 caractères minimum)").fill("Phrase-de-passe-camille-2026");
  await camille.getByLabel("Confirmer le mot de passe").fill("Phrase-de-passe-camille-2026");
  await camille.getByRole("button", { name: "Créer mon compte" }).click();

  await expect(camille).toHaveURL(/\/proches\/securite$/);
  await expect(camille.getByRole("heading", { level: 1, name: "Sécurité" })).toBeVisible();
  await expect(camille.getByText("Dernière étape.")).toBeVisible();
  await expectNoA11yViolations(camille);

  // Le cockpit et ses API sont à Alex seul ; sans passkey ni TOTP, ses espaces restent fermés.
  await camille.goto("/");
  await expect(camille).toHaveURL(/\/proches\/securite$/);
  for (const path of ["/api/search?q=maison", "/api/notifications", "/api/homestead/plan"]) {
    expect((await camille.request.get(path)).status()).toBe(403);
  }
  // Le lien ne sert plus.
  await camille.goto(new URL(link).pathname);
  await expect(camille.getByText("Ce lien d'invitation ne vaut plus")).toBeVisible();

  const rows = await pool.query<{ role: string; spaces: string }>(
    `SELECT u.role, string_agg(s.space || ':' || s.level, ',' ORDER BY s.space) AS spaces
       FROM "user" u JOIN member_spaces s ON s.user_id = u.id WHERE u.email = 'camille@example.test' GROUP BY u.role`,
  );
  expect(rows.rows).toEqual([{ role: "member", spaces: "calendrier:read,maison:write" }]);
});

test("Alex voit Camille, lui ouvre les Livres et partage son agenda", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now() WHERE "userId" IN (SELECT id FROM "user" WHERE role = 'owner')`);
  await owner.goto("/reglages/proches");
  const list = owner.getByRole("list", { name: "Proches" });
  await expect(list).toContainText("Camille");
  await expect(list).toContainText("sécurité à terminer");
  await list.getByLabel(/^Livres/).selectOption("write");
  await list.getByLabel(/^Streameo/).selectOption("write");
  await list.getByLabel(/^Vacances/).selectOption("write");
  await list.getByRole("button", { name: "Enregistrer les espaces de Camille" }).click();
  await expect(owner.getByText("Espaces enregistrés.")).toBeVisible();

  const calendars = owner.getByRole("list", { name: "Calendriers" });
  const toggle = calendars.getByRole("button", { name: /Agenda e2e, partage avec les proches/ });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(owner.getByText("Calendrier partagé.")).toBeVisible();
  await expect(calendars.getByRole("button", { name: /Agenda e2e, partage avec les proches/ })).toHaveAttribute("aria-pressed", "true");

  await owner.getByLabel("Profil Camille (e2e-16)").selectOption({ label: "Camille" });
  await expect(owner.getByText("Profil relié.")).toBeVisible();

  const sharing = owner.getByRole("form", { name: "Partage du voyage Voyage commun (e2e-16)" });
  await sharing.getByLabel("Camille").check();
  await sharing.getByRole("button", { name: /Enregistrer/ }).click();
  await expect(owner.getByText("Partage enregistré.")).toBeVisible();
  await expectNoA11yViolations(owner);
});

test("Camille, protégée, parcourt les Livres et demande un livre", async () => {
  await pool.query(`UPDATE "user" SET "twoFactorEnabled" = true WHERE email = 'camille@example.test'`);
  await pool.query(
    `INSERT INTO passkey (id, name, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp", "createdAt")
     SELECT 'passkey-e2e-camille', 'iPhone', 'cle-fictive', id, 'credential-e2e-camille', 0, 'singleDevice', false, now()
       FROM "user" WHERE email = 'camille@example.test'`,
  );
  await camille.goto("/proches");
  await expect(camille.getByRole("heading", { level: 1, name: "Bonjour Camille" })).toBeVisible();
  await expectNoA11yViolations(camille);
  await camille.getByRole("link", { name: "Livres" }).click();
  await expect(camille).toHaveURL(/\/proches\/livres$/);
  const shelf = camille.getByRole("list", { name: "Livres" });
  const book = shelf.getByRole("listitem").filter({ hasText: "Roman partagé (e2e-16)" });
  await expect(book).toContainText("Disponible");
  await expectNoA11yViolations(camille);
  await book.getByRole("button", { name: /Demander ce livre/ }).click();
  await expect(book.getByText("Demande envoyée", { exact: true })).toBeVisible();

  const task = await pool.query<{ title: string; status: string }>(
    `SELECT i.title, t.status FROM member_book_requests r JOIN tasks t ON t.item_id = r.task_item_id JOIN items i ON i.id = t.item_id
      WHERE r.book_item_id = $1`,
    [bookId],
  );
  expect(task.rows).toEqual([{ title: "Prêter « Roman partagé (e2e-16) » à Camille", status: "inbox" }]);
  // L'agenda partagé : l'événement commun, son lieu, jamais ses notes.
  await camille.goto("/proches");
  await camille.getByRole("link", { name: "Calendrier" }).click();
  await expect(camille).toHaveURL(/\/proches\/calendrier$/);
  const picnic = camille.getByRole("listitem").filter({ hasText: "Pique-nique commun (e2e-16)" });
  await expect(picnic).toContainText("Parc fictif");
  await expect(picnic).toContainText("12:00 – 14:00");
  await expect(camille.getByText("Note privée (e2e-16)")).toHaveCount(0);
  await expectNoA11yViolations(camille);

  // La Maison : ses lumières et son chauffage, jamais la serrure, l'alarme ni les scènes.
  await camille.goto("/proches");
  await camille.getByRole("link", { name: "Maison" }).click();
  await expect(camille).toHaveURL(/\/proches\/maison$/);
  await expect(camille.getByText("Lampe du salon", { exact: true })).toBeVisible();
  for (const hidden of ["Porte d'entrée", "Alarme", "Porte du garage", "Soirée film", "Fenêtre chambre"]) {
    await expect(camille.getByText(hidden, { exact: true })).toHaveCount(0);
  }
  await expectNoA11yViolations(camille);
  const calls = ha.calls.length;
  await camille.getByRole("button", { name: /^(Allumer|Éteindre) : Lampe du salon$/ }).click();
  await expect.poll(() => ha.calls.slice(calls).map((c) => c.body.entity_id)).toEqual(["light.salon"]);
  const refused = await camille.request.post("/api/espaces/maison/action", {
    data: { entityId: "lock.porte_entree", service: "unlock" },
    headers: { origin: E2E_BASE_URL },
  });
  expect(refused.status()).toBe(403);
  expect(ha.calls.length).toBe(calls + 1);

  // Streameo : la reprise de son profil, qu'elle peut oublier.
  await camille.goto("/proches/streameo");
  await expect(camille.getByText("Ton profil : Profil Camille (e2e-16).")).toBeVisible();
  const resume = camille.getByRole("list").filter({ hasText: "Film partagé (e2e-16)" });
  await expect(resume).toContainText("30 % vu");
  await expectNoA11yViolations(camille);
  await resume.getByRole("button", { name: "Oublier : Film partagé (e2e-16)" }).click();
  await expect(camille.getByText("Rien à reprendre.")).toBeVisible();

  // Vacances : le voyage partagé, son itinéraire, et une chose à préparer qu'elle ajoute puis coche.
  await camille.goto("/proches/vacances");
  await camille.getByRole("link", { name: "Voyage commun (e2e-16)" }).click();
  await expect(camille.getByRole("heading", { level: 1, name: "Voyage commun (e2e-16)" })).toBeVisible();
  await expect(camille.getByText("Porto (e2e-16)")).toBeVisible();
  await expectNoA11yViolations(camille);
  const add = camille.getByRole("form", { name: "Ajouter une chose à préparer" });
  await add.getByLabel("À préparer").fill("Crème solaire (e2e-16)");
  await add.getByRole("button", { name: "Ajouter" }).click();
  const line = camille.getByRole("list", { name: "À préparer" }).getByLabel("Crème solaire (e2e-16)");
  await expect(line).not.toBeChecked();
  await line.check();
  await expect(camille.getByRole("list", { name: "À préparer" }).getByLabel("Crème solaire (e2e-16)")).toBeChecked();
  await expect
    .poll(
      async () =>
        (await pool.query(`SELECT t.status FROM tasks t JOIN items i ON i.id = t.item_id WHERE i.title = 'Crème solaire (e2e-16)'`)).rows,
    )
    .toEqual([{ status: "done" }]);

  // Les pages et routes d'Alex restent fermées, même sécurité complète.
  await camille.goto("/inventaire/livres");
  await expect(camille).toHaveURL(/\/proches$/);
  expect((await camille.request.get(`/api/inventaire/livres/${bookId}/couverture`)).status()).toBe(403);
});

test("Wishlist et bucket list : Camille offre une envie, Alex n'en voit rien", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now() WHERE "userId" IN (SELECT id FROM "user" WHERE role = 'owner')`);
  await owner.goto("/reglages/proches");
  const list = owner.getByRole("list", { name: "Proches" });
  await list.getByLabel(/^Wishlist/).selectOption("write");
  await list.getByLabel(/^Bucket list/).selectOption("read");
  await list.getByRole("button", { name: "Enregistrer les espaces de Camille" }).click();
  await expect(owner.getByText("Espaces enregistrés.")).toBeVisible();

  await camille.goto("/proches");
  await camille.getByRole("link", { name: "Wishlist" }).click();
  await expect(camille.getByRole("heading", { level: 1, name: "Wishlist d'Alex" })).toBeVisible();
  await expectNoA11yViolations(camille);
  await camille.getByRole("button", { name: "Je l'offre : Casque fictif (e2e-16)" }).click();
  await expect(camille.getByText("Tu l'offres", { exact: true })).toBeVisible();
  expect((await pool.query(`SELECT user_id FROM wish_reservations WHERE wish_item_id = $1`, [wishId])).rowCount).toBe(1);

  await camille.goto("/proches");
  await camille.getByRole("link", { name: "Bucket list" }).click();
  await expect(camille.getByText("Aurore boréale (e2e-16)")).toBeVisible();
  await expectNoA11yViolations(camille);

  // La surprise : la wishlist d'Alex ne dit ni « pris » ni par qui.
  await owner.goto("/inventaire/wishlist");
  await expect(owner.getByText("Casque fictif (e2e-16)").first()).toBeVisible();
  await expect(owner.getByText(/Tu l'offres|Déjà pris|Camille/)).toHaveCount(0);
});

test("Alex retire l'accès de Camille : sa session ne vaut plus rien", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now() WHERE "userId" IN (SELECT id FROM "user" WHERE role = 'owner')`);
  await owner.goto("/reglages/proches");
  const list = owner.getByRole("list", { name: "Proches" });

  owner.once("dialog", (dialog) => void dialog.accept());
  await list.getByRole("button", { name: "Retirer l'accès de Camille" }).click();
  await expect(owner.getByText("Accès retiré.")).toBeVisible();
  await expect(owner.getByRole("list", { name: "Proches" })).toHaveCount(0);
  expect((await pool.query(`SELECT 1 FROM "user" WHERE email = 'camille@example.test'`)).rowCount).toBe(0);
  await camille.goto("/proches/livres");
  await expect(camille).toHaveURL(/\/connexion$/);
});
