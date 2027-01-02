import { expect, test, type Page, type Route } from "@playwright/test";
import { runAction } from "../../src/actions/run";
import { createPool, withTransaction, type Pool } from "../../src/lib/db";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { createLogger } from "../../src/lib/logger";
import { addDays, localDate } from "../../src/lib/time";
import { getConnector, saveConnector } from "../../src/connectors/store";
import { findDefinition } from "../../src/connectors/registry";
import { runConnectorPush, runConnectorSync } from "../../src/connectors/runner";
import { applyRemoteMessage } from "../../src/domains/mail/mailbox";
import type { NormalizedMessage } from "../../src/domains/mail/message";
import { triagePending } from "../../src/domains/mail/triage";
import { processAutomationEvents, runDueAutomations, startAutomations } from "../../src/automations/engine";
import { FAKE_ANTHROPIC_KEY, FakeAnthropicRemote, reply } from "../support/fake-anthropic";
import { FAKE_APP_API_KEY } from "../support/fake-app";
import { FAKE_SLACK_TOKEN } from "../support/fake-slack";
import {
  E2E_BASE_URL,
  E2E_ENCRYPTION_KEYS,
  E2E_FAKE_AI_URL,
  E2E_FAKE_APP_URL,
  E2E_FAKE_WEATHER_URL,
  E2E_OWNER_STATE,
} from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 2, dans l'ordre où Alex le vivra après la mise à jour :
 * clé Claude → premiers mails triés (tâche et colis créés par les règles) →
 * fiche d'un mail, correction du tri, réponse proposée puis envoyée →
 * assistant et proposition validée → « Dis Siri, SYLAS » → centre
 * d'automatisations → Powerchair Manager branché au méga hub → cockpit.
 *
 * Il reprend la session ouverte par tests/e2e/socle.spec.ts (projet
 * Playwright dépendant). Claude, Open-Meteo et l'application du hub sont de
 * faux services locaux (tests/support/e2e-fakes.ts). Il n'y a pas de worker
 * pendant les tests : quand un parcours a besoin de lui (tri, règles,
 * synchronisation), le test appelle les mêmes fonctions du cœur que lui
 * (`worker` ci-dessous).
 */
const ai = new FakeAnthropicRemote(E2E_FAKE_AI_URL);
const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
const aiDeps = { keyring, env: { SYLAS_ANTHROPIC_BASE_URL: E2E_FAKE_AI_URL } };
const engineDeps = { ai: aiDeps, weather: { baseUrl: E2E_FAKE_WEATHER_URL } };
const logger = createLogger("warn", { process: "e2e-worker" });
const today = localDate();

test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const ids = { matchMail: "", orderMail: "" };

/** Ce que ferait le worker du NAS (scripts/worker.ts), appelé à la demande du test. */
const worker = {
  triage: () => triagePending(pool, aiDeps),
  async rules() {
    await processAutomationEvents(pool, engineDeps);
    await runDueAutomations(pool, engineDeps);
  },
  /** Envoie les changements en attente vers l'application, puis la relit. */
  async connector(id: string) {
    const definition = findDefinition((await getConnector(pool, id))!.kind)!;
    await runConnectorPush(pool, keyring, (await getConnector(pool, id))!, definition, logger);
    return runConnectorSync(pool, keyring, (await getConnector(pool, id))!, definition, logger, "manual");
  },
};

function message(m: Pick<NormalizedMessage, "providerId" | "subject" | "from" | "receivedAt"> & Partial<NormalizedMessage>) {
  const full: NormalizedMessage = {
    threadId: m.providerId,
    messageIdHeader: `<${m.providerId}@example.test>`,
    inReplyTo: null,
    references: null,
    folder: "inbox",
    labels: ["INBOX"],
    to: [{ name: "Alex", address: "club@example.test" }],
    cc: [],
    replyTo: [],
    snippet: "",
    bodyText: null,
    bodyHtml: null,
    sentAt: m.receivedAt,
    isRead: false,
    isStarred: false,
    attachments: [],
    listUnsubscribe: null,
    listId: null,
    isBulk: false,
    sizeBytes: 4096,
    ...m,
  };
  return full;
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
  // Le worker démarre après la mise à jour : il installe les règles de SYLAS et se place au bout du journal.
  await startAutomations(pool);
  await ai.reset();
});

test.afterAll(async () => {
  await pool?.end();
  await page?.context().close();
});

test("réglages › IA : la clé Claude est chiffrée et jamais réaffichée", async () => {
  await page.goto("/reglages/ia");
  await expect(page.getByRole("heading", { name: "IA", level: 1 })).toBeVisible();
  await expect(page.getByText("Aucune clé : le tri, les brouillons et l'assistant attendent.")).toBeVisible();
  await page.getByLabel("Clé API Anthropic").fill(FAKE_ANTHROPIC_KEY);
  await page.getByRole("button", { name: "Enregistrer la clé" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Clé enregistrée (chiffrée)." })).toBeVisible();
  await expect(page.getByText(`Clé enregistrée, se terminant par …${FAKE_ANTHROPIC_KEY.slice(-4)}.`)).toBeVisible();
  await expect(page.getByLabel("Clé API Anthropic (remplace l'actuelle)")).toHaveValue("");
  const stored = await pool.query<{ api_key_encrypted: string }>(`SELECT api_key_encrypted FROM ai_settings`);
  expect(stored.rows[0]!.api_key_encrypted).not.toContain("sk-ant");

  // Le plafond, en euros, se règle maintenant dans Réglages › Budget (lot 13).
  await expect(page.getByRole("link", { name: "Régler le plafond dans Budget" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("réglages › Mails : applications gardées, et « Brancher » ouvre bien la page de Google et de Microsoft", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  // Google et Microsoft ne sont pas joignables pendant les tests : une fausse page prend leur place, sans quitter le navigateur.
  const providerPages: string[] = [];
  for (const host of ["https://accounts.google.com/**", "https://login.microsoftonline.com/**"]) {
    await page.route(host, async (route) => {
      providerPages.push(route.request().url());
      await route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Fournisseur</title><h1>Page du fournisseur</h1>" });
    });
  }
  await page.goto("/reglages/mails");
  const google = page.getByRole("region", { name: /Application Google/ });
  await google.getByLabel("Identifiant client").fill("1234567890-e2e.apps.googleusercontent.test");
  await google.getByLabel(/Secret client/).fill("secret-google-e2e");
  await google.getByRole("button", { name: /Enregistrer Google/ }).click();
  await expect(google.getByRole("status").filter({ hasText: "Application enregistrée." })).toBeVisible();
  await expect(google.getByText(/Enregistrée \(secret …-e2e\)/)).toBeVisible();
  // Réenregistrer sans ressaisir le secret le garde.
  await google.getByRole("button", { name: /Enregistrer Google/ }).click();
  await expect(google.getByRole("status").filter({ hasText: "Application enregistrée." })).toBeVisible();
  await expect(google.getByText(/Enregistrée \(secret …-e2e\)/)).toBeVisible();

  const microsoft = page.getByRole("region", { name: /Application Microsoft/ });
  await microsoft.getByLabel("Identifiant client").fill("00000000-0000-4000-8000-00000000e2e0");
  await microsoft.getByLabel(/Secret client/).fill("secret-microsoft-e2e");
  await microsoft.getByRole("button", { name: /Enregistrer Microsoft/ }).click();
  await expect(microsoft.getByRole("status").filter({ hasText: "Application enregistrée." })).toBeVisible();
  // Une fin de validité en l'an 8 (faute de frappe) est refusée par le serveur, avec la raison.
  const typo = await page.request.put("/api/mail/oauth-apps", {
    headers: { Origin: E2E_BASE_URL },
    data: { provider: "microsoft", clientId: "00000000-0000-4000-8000-00000000e2e0", secretExpiresOn: "0008-03-01" },
  });
  expect(typo.status()).toBe(400);
  expect(JSON.stringify(await typo.json())).toMatch(/année entre 1850 et 2200/);

  await page.reload();
  // Le formulaire s'ouvre dans une fenêtre, depuis le bouton du bloc (règle 8 des Réglages).
  const openConnect = () =>
    page.getByRole("region", { name: "Brancher une boîte" }).getByRole("button", { name: "Brancher une boîte" }).click();
  const connect = page.getByRole("dialog", { name: "Brancher une boîte" });
  await openConnect();
  await expect(connect.getByLabel("Nom de la boîte")).toHaveCSS("background-image", "none");
  await expect(connect.getByLabel("Fournisseur")).not.toHaveCSS("background-image", "none");
  await expect(connect.getByRole("button", { name: "Brancher Gmail" })).toBeVisible();
  await connect.getByLabel("Nom de la boîte").fill("Gmail du club (essai)");
  await connect.getByRole("button", { name: /Brancher/ }).click();
  await page.waitForURL(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth/);
  const googleUrl = new URL(page.url());
  expect(googleUrl.searchParams.get("client_id")).toBe("1234567890-e2e.apps.googleusercontent.test");
  expect(googleUrl.searchParams.get("redirect_uri")).toBe(`${E2E_BASE_URL}/api/mail/oauth/retour`);
  expect(googleUrl.searchParams.get("code_challenge_method")).toBe("S256");

  await page.goto("/reglages/mails");
  await openConnect();
  await connect.getByLabel("Fournisseur").selectOption("microsoft");
  await expect(connect.getByRole("button", { name: "Brancher Outlook" })).toBeVisible();
  await connect.getByLabel("Nom de la boîte").fill("Outlook perso (essai)");
  await connect.getByRole("button", { name: /Brancher/ }).click();
  await page.waitForURL(/^https:\/\/login\.microsoftonline\.com\/consumers\/oauth2\/v2\.0\/authorize/);
  expect(providerPages).toHaveLength(2);

  // Lot 20 : Google Agenda passe par la même application et le même retour, avec la seule portée de l'agenda.
  await page.goto("/reglages/agenda");
  await expectNoA11yViolations(page);
  const agenda = page.getByRole("region", { name: /^Google Agenda/ });
  // Le bouton du bloc ouvre la fenêtre (règle 8 des Réglages) ; celui de la fenêtre part chez Google.
  await agenda.getByRole("button", { name: "Brancher un agenda Google" }).click();
  await page.getByRole("dialog", { name: "Brancher un agenda Google" }).getByRole("button", { name: "Brancher un agenda Google" }).click();
  await page.waitForURL(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth/);
  const agendaUrl = new URL(page.url());
  expect(agendaUrl.searchParams.get("redirect_uri")).toBe(`${E2E_BASE_URL}/api/mail/oauth/retour`);
  expect(agendaUrl.searchParams.get("scope")).toContain("https://www.googleapis.com/auth/calendar");
  expect(agendaUrl.searchParams.get("scope")).not.toContain("gmail");
  expect(providerPages).toHaveLength(3);

  // Retour d'un fournisseur sans autorisation : la raison s'affiche.
  await page.goto("/api/mail/oauth/retour?error=access_denied&state=inconnu");
  await expect(page.getByRole("alert").filter({ hasText: /Branchement interrompu/ })).toBeVisible();
  await page.unroute("https://accounts.google.com/**");
  await page.unroute("https://login.microsoftonline.com/**");
  // Les applications restent pour la suite (aucune boîte branchée : la suite du lot ne les lit pas).
});

test("plan 06 : « Brancher » explique chaque échec, débloque le bouton et garde la saisie", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.goto("/reglages/mails");
  await page.getByRole("region", { name: "Brancher une boîte" }).getByRole("button", { name: "Brancher une boîte" }).click();
  const connect = page.getByRole("dialog", { name: "Brancher une boîte" });
  const button = connect.getByRole("button", { name: /Brancher/ });
  const label = connect.getByLabel("Nom de la boîte");
  await label.fill("Gmail du club (échecs)");
  await connect.getByLabel("Contexte par défaut").selectOption("tigerstorm");

  // Chaque réponse possible de POST /api/mail/accounts, simulée : le message dit quoi faire, rien n'est perdu.
  const cases: { name: string; respond: (route: Route) => Promise<void>; message: RegExp }[] = [
    {
      name: "réseau coupé",
      respond: (route) => route.abort("internetdisconnected"),
      message: /SYLAS ne répond pas : vérifie ta connexion/,
    },
    {
      name: "page d'erreur d'un relais",
      respond: (route) => route.fulfill({ status: 502, contentType: "text/html", body: "<html>Bad gateway</html>" }),
      message: /HTTP 502/,
    },
    {
      name: "HTML au lieu de JSON",
      respond: (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Connexion</title>" }),
      message: /Réponse inattendue du serveur : recharge la page/,
    },
    {
      name: "adresse absente",
      respond: (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }),
      message: /n'a pas rendu l'adresse de Google : recharge la page, puis rebranche/,
    },
    {
      name: "adresse chez un autre fournisseur",
      respond: (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ authorizeUrl: "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?x=1" }),
        }),
      message: /pas la page de Google\) : le branchement est annulé/,
    },
    {
      name: "adresse en http",
      respond: (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ authorizeUrl: "http://accounts.google.com/x" }),
        }),
      message: /pas la page de Google/,
    },
  ];
  for (const failure of cases) {
    await page.route("**/api/mail/accounts", (route) => failure.respond(route));
    await button.click();
    await expect(connect.getByRole("alert"), failure.name).toHaveText(failure.message);
    await expect(button, failure.name).toBeEnabled();
    await expect(label, failure.name).toHaveValue("Gmail du club (échecs)");
    await expect(connect.getByLabel("Contexte par défaut")).toHaveValue("tigerstorm");
    expect(page.url(), failure.name).toMatch(/\/reglages\/mails/);
    await page.unroute("**/api/mail/accounts");
  }

  // Connexion de plus de 30 minutes : la protection reste, et le bouton qui la renouvelle est là.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '40 minutes'`);
  await button.click();
  await expect(connect.getByRole("alert")).toHaveText(/reconfirme ton identité/);
  await expect(connect.getByRole("button", { name: "Reconfirmer mon identité" })).toBeVisible();
  await expect(button).toBeEnabled();
  await expect(label).toHaveValue("Gmail du club (échecs)");
  await expectNoA11yViolations(page);

  // Le retour du fournisseur après 30 minutes : une phrase, pas un code, et la demande n'est pas consommée.
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.goto("/reglages/agenda");
  await page.route("https://accounts.google.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Fournisseur</title><h1>Page du fournisseur</h1>" }),
  );
  await page
    .getByRole("region", { name: /^Google Agenda/ })
    .getByRole("button", { name: "Brancher un agenda Google" })
    .click();
  await page.getByRole("dialog", { name: "Brancher un agenda Google" }).getByRole("button", { name: "Brancher un agenda Google" }).click();
  await page.waitForURL(/^https:\/\/accounts\.google\.com\//);
  const state = new URL(page.url()).searchParams.get("state")!;
  await page.unroute("https://accounts.google.com/**");
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '40 minutes'`);
  const pending = async () => (await pool.query(`SELECT 1 FROM oauth_states WHERE expires_at > now()`)).rowCount;
  const before = await pending();
  await page.goto(`/api/mail/oauth/retour?state=${encodeURIComponent(state)}&code=code-e2e`);
  await expect(page).toHaveURL(/\/reglages\/agenda\?erreur=.*reconfirmer=1/);
  const alert = page.getByRole("alert").filter({ hasText: /Branchement interrompu/ });
  await expect(alert).toHaveText(/ta connexion à SYLAS a plus de 30 minutes : reconfirme ton identité ci-dessous, puis rebranche/);
  await expect(alert).not.toContainText("RECENT_AUTH_REQUIRED");
  await expect(page.getByRole("button", { name: "Reconfirmer mon identité" })).toBeVisible();
  expect(await pending()).toBe(before);
  await expectNoA11yViolations(page);
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
});

test("mails : boîte unifiée triée par l'IA, tâche et colis créés par les règles", async () => {
  // Une boîte Gmail branchée (sans Google pendant les tests) qui reçoit trois mails.
  const receivedAt = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000);
  const ctx = {
    connectorId: "e2e-gmail",
    contextId: "tigerstorm",
    actor: "connector:e2e-gmail" as const,
    triageEnabled: true,
    triageFrom: receivedAt(48),
  };
  await withTransaction(pool, async (client) => {
    await saveConnector(client, keyring, {
      id: "e2e-gmail",
      kind: "gmail",
      label: "Gmail du club",
      contextId: "tigerstorm",
      config: {
        provider: "google",
        address: "club@example.test",
        archiveSinceMonths: 24,
        triage: true,
        triageFrom: ctx.triageFrom.toISOString(),
      },
    });
    await applyRemoteMessage(
      client,
      ctx,
      message({
        providerId: "e2e-match",
        subject: "Feuille de match à renvoyer avant vendredi",
        from: { name: "Camille Exemple", address: "camille@example.test" },
        receivedAt: receivedAt(1),
        snippet: "Peux-tu signer la feuille de match et me la renvoyer ?",
        bodyText: "Bonjour Alex,\n\nPeux-tu signer la feuille de match et me la renvoyer avant vendredi ?\n\nMerci,\nCamille",
      }),
    );
    await applyRemoteMessage(
      client,
      ctx,
      message({
        providerId: "e2e-commande",
        subject: "Votre commande 4521 est expédiée",
        from: { name: "Boutique Exemple", address: "commandes@boutique.example.test" },
        receivedAt: receivedAt(2),
        snippet: "Votre colis est en route.",
        bodyText: "Votre commande 4521 est en route.",
        bodyHtml:
          '<p>Bonjour,</p><p>Votre commande <strong>4521</strong> est en route.</p><img src="https://pixel.example.test/ouvert.gif" alt=""><script>alert("x")</script>',
      }),
    );
    await applyRemoteMessage(
      client,
      ctx,
      message({
        providerId: "e2e-lettre",
        subject: "Les nouvelles du mois",
        from: { name: "La lettre du club", address: "lettre@news.example.test" },
        receivedAt: receivedAt(3),
        snippet: "Au programme ce mois-ci : le stage de printemps.",
        listUnsubscribe: "<https://news.example.test/desinscription>",
        isBulk: true,
      }),
    );
  });

  // Le tri passe (les plus récents d'abord) ; la newsletter est rangée par une règle, sans Claude.
  await ai.queue(
    reply.json({
      type: "action",
      urgency: 3,
      context: "tigerstorm",
      summary: "Camille attend la feuille de match signée avant vendredi.",
      dueOn: addDays(today, 3),
      dueReason: "avant vendredi",
      needsReply: true,
      parcel: null,
      appRequest: null,
    }),
    reply.json({
      type: "commande",
      urgency: 1,
      context: "perso",
      summary: "La commande 4521 est expédiée.",
      // Comme Claude avec le schéma des sorties structurées : "" quand l'information manque.
      dueOn: "",
      dueReason: "",
      needsReply: false,
      parcel: {
        merchant: "Boutique Exemple",
        orderNumber: "4521",
        carrier: "bpost",
        trackingNumber: "CD123456789BE",
        trackingUrl: "https://suivi.example.test/CD123456789BE",
        status: "shipped",
        orderedOn: "",
        expectedOn: addDays(today, 2),
        deliveredOn: "",
      },
      appRequest: null,
    }),
  );
  expect(await worker.triage()).toMatchObject({ triaged: 2, rules: 1, failed: 0 });
  await worker.rules();

  await page.goto("/mails");
  await expect(page.getByRole("heading", { name: "Mails", level: 1 })).toBeVisible();
  const list = page.getByRole("region", { name: /À traiter/ });
  await expect(list.getByRole("link", { name: /Feuille de match à renvoyer avant vendredi/ })).toBeVisible();
  // V7 M6 : l'extrait du mail par défaut, le résumé de l'IA à la demande.
  await page.getByRole("link", { name: "Extrait — passer au résumé IA" }).click();
  await expect(list.getByText("Camille attend la feuille de match signée avant vendredi.")).toBeVisible();
  await expect(
    page.getByRole("region", { name: /Colis suivis/ }).getByRole("link", { name: "Boutique Exemple · commande 4521" }),
  ).toBeVisible();
  await expectNoA11yViolations(page);

  // V7 M5 : les newsletters sont l'une des 22 catégories, rangées sous « Publications et alertes ».
  const views = page.getByRole("navigation", { name: "Vues des mails" });
  await views.locator("summary").filter({ hasText: "Publications et alertes" }).click();
  await views.getByRole("link", { name: "Newsletters", exact: true }).click();
  await expect(page.getByRole("link", { name: /Les nouvelles du mois/ })).toBeVisible();

  await page.getByLabel("Chercher dans les mails").fill("feuille");
  await page.getByRole("button", { name: "Chercher" }).click();
  await expect(page.getByRole("heading", { name: /Recherche « feuille »/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Feuille de match à renvoyer avant vendredi/ })).toBeVisible();

  // Le colis arrive : Alex le marque livré, le délai de retour apparaît.
  await page.goto("/mails?vue=commandes");
  await page.getByLabel("État du colis").selectOption("delivered");
  await expect(page.getByText(/retour jusqu'au/)).toBeVisible();

  const rows = await pool.query<{ id: string; provider_id: string }>(
    `SELECT item_id AS id, provider_id FROM mail_messages WHERE connector_id = 'e2e-gmail'`,
  );
  ids.matchMail = rows.rows.find((r) => r.provider_id === "e2e-match")!.id;
  ids.orderMail = rows.rows.find((r) => r.provider_id === "e2e-commande")!.id;
});

test("fiche d'un mail : HTML sans risque, tri corrigé, réponse proposée puis envoyée", async () => {
  // Corps HTML nettoyé, dans une iframe sans script ; pixels espions bloqués.
  await page.goto(`/mails/${ids.orderMail}`);
  const frame = page.frameLocator('iframe[title="Contenu du mail"]');
  await expect(frame.getByText("est en route.")).toBeVisible();
  await expect(frame.locator("script")).toHaveCount(0);
  const html = await page.request.get(`/api/mails/${ids.orderMail}/html`);
  expect(html.headers()["content-security-policy"]).toMatch(/^sandbox; default-src 'none'; img-src data:;/);
  expect(html.headers()["x-frame-options"]).toBe("SAMEORIGIN");
  // Le script est retiré ; l'image distante reste dans le HTML mais la politique (img-src data:) l'empêche de se charger.
  expect(await html.text()).not.toContain("<script");
  const withImages = await page.request.get(`/api/mails/${ids.orderMail}/html?images=1`);
  expect(withImages.headers()["content-security-policy"]).toContain("img-src data: https:;");

  await page.goto(`/mails/${ids.matchMail}`);
  await expect(page.getByRole("heading", { name: "Feuille de match à renvoyer avant vendredi", level: 1 })).toBeVisible();
  const triage = page.getByRole("region", { name: /Tri/ });
  await expect(triage.getByText(/À faire · urgence haute · échéance/)).toBeVisible();
  // La règle « Mail → tâche » a créé la tâche, liée au mail.
  await expect(
    page.getByRole("region", { name: /Éléments liés/ }).getByRole("link", { name: /Camille attend la feuille de match/ }),
  ).toBeVisible();
  await expectNoA11yViolations(page);

  await page.locator("summary").filter({ hasText: "Corriger le tri" }).click();
  await page.getByLabel("Urgence").selectOption("4");
  await triage.getByRole("button", { name: "Corriger le tri" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Tri corrigé." })).toBeVisible();
  await expect(triage.getByText(/urgence critique/)).toBeVisible();

  await ai.queue(reply.text("Bonjour Camille,\n\nJe te renvoie la feuille signée jeudi.\n\nAlex"));
  await page.getByLabel("Consigne pour l'IA (facultatif)").fill("Confirme pour jeudi");
  await page.getByRole("button", { name: "Proposer une réponse" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Brouillon proposé : relis-le avant d'envoyer." })).toBeVisible();
  // Communication V7 (07B) : le brouillon proposé s'ouvre dans la fenêtre de rédaction, à relire avant d'envoyer.
  const composer = page.locator(".composer-window").filter({ visible: true });
  await expect(composer.getByRole("textbox", { name: "Paragraphe 2", exact: true })).toHaveText("Je te renvoie la feuille signée jeudi.");
  await expect(composer.getByLabel("À", { exact: true })).toHaveValue("Camille Exemple <camille@example.test>");
  expect((await ai.state()).lastUserText).toContain("Confirme pour jeudi");

  await composer.getByLabel("Suivre la réponse (tâche en attente, relance proposée après 5 jours)").check();
  await composer.getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(page.getByText("Réponse en cours d'envoi : le worker l'envoie dans les secondes qui viennent.")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("mails du 17/12 : un expéditeur relié à une casquette, et les mails du carnet en tête", async () => {
  await page.goto(`/mails/${ids.orderMail}`);
  const link = page.getByRole("form", { name: "Relier l'expéditeur à une casquette" });
  await link.getByLabel("Casquette de cet expéditeur").selectOption("perso");
  await link.getByLabel("Pour").selectOption("domain");
  await link.getByRole("button", { name: "Relier" }).click();
  await expect(link.getByRole("status")).toHaveText(/Expéditeur relié/);
  const context = await pool.query<{ context_id: string }>(`SELECT context_id FROM items WHERE id = $1`, [ids.orderMail]);
  expect(context.rows[0]!.context_id).toBe("perso");

  await page.goto("/reglages/mails");
  const senders = page.getByRole("region", { name: /Expéditeurs reliés/ });
  await expect(senders.getByText("@boutique.example.test")).toBeVisible();
  await expectNoA11yViolations(page);
  await senders.getByRole("button", { name: "Délier @boutique.example.test" }).click();
  await expect(senders.getByText("Aucun expéditeur relié.", { exact: false })).toBeVisible();

  // Camille entre dans le carnet : ses mails portent « Contact », les autres non.
  await runAction(pool, { kind: "owner" }, "crm.person.create", {
    givenName: "Camille",
    familyName: "Exemple",
    emails: [{ label: "perso", value: "camille@example.test" }],
    inICloud: false,
  });
  await page.goto("/mails?vue=tout");
  const camille = page.locator(".conv-row").filter({ hasText: "Feuille de match" }).first();
  await expect(camille.getByText("Contact", { exact: true })).toBeVisible();
  const shop = page.locator(".conv-row").filter({ hasText: "commande 4521" }).first();
  await expect(shop.getByText("Contact", { exact: true })).toHaveCount(0);
});

test("assistant : une demande devient une proposition, validée par Alex", async () => {
  await ai.queue(
    reply.tool("proposer_tache", {
      titre: "Réserver le terrain pour le tournoi",
      echeance: "2030-03-14",
      contexte: "tigerstorm",
      importance: 3,
    }),
    reply.text("Je te propose la tâche ci-dessous : elle n'existera qu'après ta validation."),
  );
  await page.goto("/assistant");
  await expect(page.getByRole("heading", { name: "Assistant", level: 1 })).toBeVisible();
  await page.getByLabel("Ta question à SYLAS").fill("Rappelle-moi de réserver le terrain pour le tournoi le 14 mars 2030");
  await page.getByRole("button", { name: "Envoyer" }).click();

  const log = page.getByRole("log", { name: "Conversation avec SYLAS" });
  await expect(log.getByText("Je te propose la tâche ci-dessous : elle n'existera qu'après ta validation.")).toBeVisible();
  const proposals = page.getByRole("group", { name: "Propositions de cette conversation" });
  // La phrase est écrite par SYLAS à partir des paramètres vérifiés, pas par Claude.
  await expect(
    proposals.getByRole("paragraph").filter({ hasText: "Créer la tâche « Réserver le terrain pour le tournoi » pour le" }),
  ).toBeVisible();
  const before = await pool.query(`SELECT 1 FROM items WHERE kind = 'task' AND title = 'Réserver le terrain pour le tournoi'`);
  expect(before.rowCount).toBe(0);
  await expectNoA11yViolations(page);

  await proposals.getByRole("button", { name: /^Valider/ }).click();
  // « Validée » s'affiche au clic ; la tâche, elle, se lit en base une fois l'écriture finie.
  await expect(proposals.getByText("ASSISTANT · VALIDÉE")).toBeVisible();
  await expect
    .poll(
      async () => (await pool.query(`SELECT 1 FROM items WHERE kind = 'task' AND title = 'Réserver le terrain pour le tournoi'`)).rowCount,
    )
    .toBe(1);
  // La conversation est gardée, titrée par la question.
  await expect(page.getByRole("link", { name: "Rappelle-moi de réserver le terrain pour le tournoi le 14…" })).toBeVisible();
});

test("« Dis Siri, SYLAS » : jeton de portée assistant, réponse à lire à voix haute", async () => {
  await page.goto("/reglages/raccourcis");
  await page.getByLabel("Nom de l'appareil").fill("iPhone e2e (Siri)");
  await page.getByLabel("Portée").selectOption("assistant");
  await page.getByRole("button", { name: "Créer un jeton" }).click();
  const token = (await page.locator("code.token").textContent())!.trim();
  await expectNoA11yViolations(page);

  const refused = await page.request.post("/api/assistant/siri", {
    headers: { authorization: "Bearer sylas_cap_inconnu" },
    data: { text: "Qu'est-ce que j'ai demain ?" },
  });
  expect(refused.status()).toBe(401);
  // Même en échec, Siri a une phrase à dire.
  expect((await refused.json()).reply).toMatch(/jeton « Assistant »/);

  await ai.queue(reply.text("Demain, une seule chose : renvoyer la feuille de match à Camille."));
  const asked = await page.request.post("/api/assistant/siri", {
    headers: { authorization: `Bearer ${token}` },
    data: { text: "Qu'est-ce que j'ai demain ?" },
  });
  expect(asked.status()).toBe(200);
  expect(await asked.json()).toEqual({
    ok: true,
    reply: "Demain, une seule chose : renvoyer la feuille de match à Camille.",
    proposals: 0,
  });
  await page.getByRole("button", { name: "J'ai copié le jeton" }).click();
});

test("automatisations : règles de SYLAS, essai à blanc, briefing lancé, règle « quand… alors… »", async () => {
  await page.goto("/automatisations");
  await expect(page.getByRole("heading", { name: "Automatisations", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Briefing du matin/, level: 3 })).toBeVisible();
  await expectNoA11yViolations(page);

  // Veille légale (ADR 0084) : sans contrôle noté pour l'année, Alex peut le noter lui-même ; l'écran le dit ensuite.
  const legalYear = Number(localDate().slice(0, 4));
  await pool.query("DELETE FROM legal_reviews WHERE year = $1", [legalYear]);
  await page.reload();
  const legal = page.getByRole("article", { name: /^Veille légale : contrôle de janvier manquant/ });
  await expect(legal.getByText(`Aucun contrôle noté pour ${legalYear}.`)).toBeVisible();
  await legal.getByRole("button", { name: `J'ai fait le contrôle de ${legalYear}` }).click();
  await expect(legal.getByText(new RegExp(`^Contrôle de ${legalYear} noté le `))).toBeVisible();
  await expect(legal.getByRole("button", { name: /J'ai fait le contrôle/ })).toHaveCount(0);
  expect((await pool.query("SELECT count(*)::int AS n FROM legal_reviews WHERE year = $1", [legalYear])).rows[0].n).toBe(1);
  // Noté à la main : aucune notification.
  expect((await pool.query("SELECT count(*)::int AS n FROM notifications WHERE source = 'veille-legale'")).rows[0].n).toBe(0);
  await expectNoA11yViolations(page);
  await pool.query("DELETE FROM legal_reviews WHERE year = $1", [legalYear]);

  // Essai à blanc : rien n'est modifié ni envoyé.
  await page.getByRole("button", { name: "Tester Secrets qui expirent" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Essai à blanc :" })).toContainText("Rien n'a été modifié ni envoyé.");

  // Interrupteur d'une règle.
  const toggle = page.getByRole("switch", { name: /Mail → tâche/ });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(page.getByRole("status").filter({ hasText: "Règle coupée." })).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();

  // « Lancer maintenant » : le worker passe et Claude écrit le briefing du jour.
  await page.getByRole("button", { name: "Lancer maintenant Briefing du matin" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Demandé : le worker la lance dans la minute." })).toBeVisible();
  await ai.queue(reply.text("Bonjour Alex. Une feuille de match à renvoyer avant vendredi, et un colis en route."));
  await worker.rules();
  await page.reload();
  const briefingRule = page.getByRole("article", { name: /Briefing du matin/ });
  await expect(briefingRule.getByRole("heading", { level: 3 })).toContainText("Fait");

  // Une règle à moi.
  await page.getByLabel("Nom de la règle").fill("Factures urgentes → tâche");
  await page.getByLabel("Type de mail").selectOption("facture");
  await page.getByLabel("Urgence au moins").selectOption("3");
  await page.getByLabel("Titre de la tâche").fill("Payer : {titre}");
  await page.getByRole("button", { name: "Créer la règle" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Règle créée et allumée." })).toBeVisible();
  const mine = page.getByRole("article", { name: /Factures urgentes → tâche/ });
  await expect(mine).toContainText("règle à toi");
  await expectNoA11yViolations(page);

  page.once("dialog", (dialog) => void dialog.accept());
  await mine.getByRole("button", { name: "Supprimer Factures urgentes → tâche" }).click();
  await expect(mine).toHaveCount(0);
});

test("méga hub : Powerchair Manager branché, tâche fermée dans l'app après validation", async () => {
  await page.goto("/reglages/hub");
  await expect(page.getByRole("heading", { name: "Applications", level: 1 })).toBeVisible();
  await page.getByLabel("Adresse de l'application").fill(E2E_FAKE_APP_URL);
  // Une clé bien formée que l'application refuse : rien n'est enregistré.
  await page.getByLabel("Clé SYLAS (créée dans l'application)").fill(`sylas_app_${"B".repeat(43)}`);
  await page.getByRole("button", { name: "Brancher l'application" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /Clé refusée par l'application/ })).toBeVisible();
  await page.getByLabel("Clé SYLAS (créée dans l'application)").fill(FAKE_APP_API_KEY);
  await page.getByRole("button", { name: "Brancher l'application" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Powerchair Manager est branchée" })).toBeVisible();
  await expect(page.getByRole("region", { name: /Applications branchées/ }).getByText("Powerchair Manager", { exact: true })).toBeVisible();
  await expectNoA11yViolations(page);

  // Le worker lit l'application (toutes les 5 minutes sur le NAS).
  expect(await worker.connector("app-powerchair-manager")).toMatchObject({ status: "ok" });
  await page.goto("/hub");
  await expect(page.getByRole("heading", { name: "Projets", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Powerchair Manager/, level: 2 })).toBeVisible();
  // Le chiffre paraît deux fois : sur la carte du projet en tête de page, et dans le bloc de l'application.
  await expect(page.getByRole("region", { name: /^Powerchair Manager/ }).getByText("FAUTEUILS SUIVIS")).toBeVisible();
  await expect(page.getByRole("link", { name: "Contrôler la batterie du fauteuil FR-102" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Fauteuil qui tire à gauche" })).toBeVisible();
  await expectNoA11yViolations(page);

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Fermer dans l'app : Contrôler la batterie du fauteuil FR-102" }).click();
  await expect(page.getByText("Fermeture en cours…")).toBeVisible();
  // Le worker envoie la fermeture (avec sa clé d'idempotence), puis relit l'application.
  await worker.connector("app-powerchair-manager");
  await page.reload();
  await expect(page.getByRole("link", { name: "Contrôler la batterie du fauteuil FR-102" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Relancer le fournisseur de pneus" })).toBeVisible();
});

test("Aujourd'hui : briefing du matin, météo, mails, colis et méga hub", async () => {
  // Le moment est imposé par l'adresse : le briefing n'est montré que le matin.
  await page.goto("/?moment=matin");
  // Plan unique 08 : le titre porte la date et l'heure d'écriture ; les points saillants, puis le texte entier à déplier.
  const briefing = page.getByRole("region", { name: /^Briefing du .* · écrit à / });
  await expect(briefing.getByRole("list", { name: "Points saillants" })).toContainText(
    "Une feuille de match à renvoyer avant vendredi, et un colis en route.",
  );
  await briefing.getByText("Lire tout le briefing").click();
  await expect(briefing.getByText("Bonjour Alex. Une feuille de match à renvoyer avant vendredi, et un colis en route.")).toBeVisible();
  await expect(briefing.getByRole("button", { name: /^Écouter · \d+ min$/ })).toBeVisible();
  await expect(briefing.getByRole("link", { name: "Archives" })).toHaveAttribute("href", "/assistant/textes");
  // Style Givre (ADR 0057) : la météo est une pastille de l'en-tête ; sa phrase entière reste lue par les lecteurs d'écran.
  await expect(page.getByRole("region", { name: "Météo" })).toContainText(/Bruxelles : 7 °C, couvert/i);
  await expect(
    page
      .getByRole("region", { name: /^À traiter/ })
      .getByRole("list", { name: "Mails" })
      .getByRole("listitem")
      .first(),
  ).toBeVisible();
  const facts = page.getByRole("region", { name: "Aujourd'hui, à savoir" });
  await expect(facts.getByText(/Boutique Exemple · commande 4521/)).toBeVisible();
  // Le méga hub se lit par projet : la carte de Parasport Manager compte ce qui est ouvert dans l'application.
  const project = page
    .getByRole("region", { name: /^Projets/ })
    .getByRole("listitem")
    .filter({ hasText: "Parasport Manager" });
  await expect(project.getByText(/ouverts? dans l'application/)).toBeVisible();
  await expectNoA11yViolations(page);
});

test("Slack (lot 20) : jeton essayé, ce qui t'attend dans « À traiter », une tâche d'un clic", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.goto("/reglages/messages");
  const panel = page.getByRole("region", { name: "Slack" });
  await panel.getByLabel(/Jeton utilisateur/).fill("xoxp-faux-0000");
  await panel.getByRole("button", { name: "Brancher Slack" }).click();
  await expect(panel.getByRole("alert")).toContainText("Jeton refusé par Slack");
  await panel.getByLabel(/Jeton utilisateur/).fill(FAKE_SLACK_TOKEN);
  await panel.getByRole("button", { name: "Brancher Slack" }).click();
  await expect(panel.getByRole("status")).toContainText("Slack est branché");
  await expectNoA11yViolations(page);

  // Le worker relève Slack.
  expect(await worker.connector("slack")).toMatchObject({ status: "ok" });
  await page.goto("/messages");
  const inbox = page.getByRole("region", { name: "Conversations" });
  await inbox.getByRole("button", { name: "Filtres" }).click();
  await inbox.getByRole("checkbox", { name: "Messages privés" }).check();
  await inbox.getByRole("button", { name: /Léa Témoin/ }).click();
  // MSG9 : le brouillon de réponse est propre à chaque conversation (il ne passe jamais à la suivante).
  const reply = page.getByRole("textbox", { name: /^Message à Léa Témoin · Slack/ });
  await reply.fill("Réponse privée");
  await expect(page.getByRole("status").filter({ hasText: "Brouillon enregistré." })).toBeVisible();
  const back = page.getByRole("button", { name: "Conversations", exact: true });
  if (await back.isVisible()) await back.click();
  await inbox.getByRole("checkbox", { name: "Messages privés" }).uncheck();
  await inbox.getByRole("checkbox", { name: "Mentions" }).check();
  await inbox.getByRole("button", { name: /Léa Témoin/ }).click();
  await expect(reply).toHaveValue("");
  await page.goto("/");
  const waiting = page.getByRole("region", { name: /^À traiter/ }).getByRole("list", { name: "Messages" });
  await expect(waiting.getByRole("listitem")).toHaveCount(2);
  await expect(waiting.getByText("Tu viens samedi au match ? le programme")).toBeVisible();
  await waiting.getByRole("button", { name: "En faire une tâche : Léa Témoin sur Slack" }).click();
  await expect(waiting.getByRole("link", { name: "Tâche créée : Léa Témoin sur Slack" })).toBeVisible();
  // La ligne part au clic, avant la réponse du serveur (audit de vitesse du 25/12/2026) : l'écriture est retenue.
  let releaseIgnore: () => void = () => undefined;
  const heldIgnore = new Promise<void>((resolve) => (releaseIgnore = resolve));
  let ignoreAsked = 0;
  await page.route("**/api/slack/attentes/**", async (route) => {
    ignoreAsked += 1;
    await heldIgnore;
    await route.continue();
  });
  await waiting.getByRole("button", { name: "Ignorer : Léa Témoin dans #general" }).click();
  await expect(waiting.getByRole("listitem")).toHaveCount(1);
  await expect.poll(() => ignoreAsked).toBe(1);
  // Recharger avant la réponse peut couper l'écriture en route : l'essai échouait alors au hasard.
  const ignored = page.waitForResponse((response) => response.url().includes("/api/slack/attentes/"));
  releaseIgnore();
  expect((await ignored).ok()).toBe(true);
  await page.unrouteAll({ behavior: "wait" });
  // Le serveur l'a bien retirée : après un rechargement, il n'en reste qu'une.
  await page.reload();
  await expect(waiting.getByRole("listitem")).toHaveCount(1);
  await expectNoA11yViolations(page);
});

test("pages du lot 2 accessibles", async () => {
  for (const [path, title] of [
    ["/mails/digest", "Digest des newsletters"],
    ["/assistant/textes", "Textes de SYLAS"],
    ["/reglages/mails", "Mails"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expectNoA11yViolations(page);
  }
  // Rien n'est resté en file chez le faux Claude : chaque appel attendu a eu lieu.
  expect((await ai.state()).queued).toBe(0);
});
