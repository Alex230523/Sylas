import { expect, test, type Page } from "@playwright/test";
import { createPool, withTransaction } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { syncCalendarList } from "../../src/domains/calendar/calendars";
import { createLocalEvent, recomputeOccurrences } from "../../src/domains/calendar/events";
import { addDays, localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE, E2E_SETUP_TOKEN } from "../support/e2e-settings";
import { secretFromUri, totpCode } from "../support/totp";
import { expectNoA11yViolations } from "./a11y";
import { openOnly } from "./fenetres";

/**
 * Parcours complet du socle (lot 0), dans l'ordre où Alex le vivra :
 * installation → second facteur TOTP → passkey → cockpit → recherche ⌘K →
 * reconnexion par passkey → reconnexion par mot de passe + code TOTP ;
 * puis le lot 1 : saisie rapide et vues des tâches, projet, agenda (événement
 * créé dans SYLAS, tâche placée dans un créneau au clavier), Raccourci iOS.
 *
 * Les tests s'enchaînent (mode « serial ») sur UNE page, munie d'un
 * authentificateur WebAuthn virtuel de Chrome qui joue le rôle de Face ID.
 * À la fin, la session du propriétaire est enregistrée pour les parcours
 * suivants (tests/e2e/lot-02.spec.ts).
 */
const OWNER = { name: "Alex", email: "alex@example.test", password: "Phrase-de-passe-e2e-2026" };

test.describe.configure({ mode: "serial" });

let page: Page;
let totpSecret = "";
const usedCodes = new Set<string>();

/** Un code TOTP pas encore utilisé (un code déjà servi peut être refusé : on attend le suivant). */
async function freshCode(): Promise<string> {
  for (;;) {
    const code = totpCode(totpSecret);
    if (!usedCodes.has(code)) {
      usedCodes.add(code);
      return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

async function signOutWithPalette() {
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Rechercher dans SYLAS ou lancer une commande" }).fill("déconnecter");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/connexion$/);
}

test.beforeAll(async ({ browser }) => {
  // Un contexte explicite (et non browser.newPage) : axe ouvre ses propres pages dedans.
  const context = await browser.newContext({ baseURL: E2E_BASE_URL, locale: "fr-BE", timezoneId: "Europe/Brussels" });
  page = await context.newPage();
  // Authentificateur de plateforme virtuel : passkey découvrable, biométrie validée.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
});

test.afterAll(async () => {
  // Session reprise par les parcours suivants (projets dépendants, playwright.config.ts).
  await page?.context().storageState({ path: E2E_OWNER_STATE });
  await page?.context().close();
});

test("sans compte, toute page mène à l'installation", async () => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/installation$/);
  await expect(page.getByText("Création du compte du propriétaire")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("l'installation refuse un mauvais jeton, puis crée le compte", async () => {
  await page.getByLabel("Jeton d'installation").fill("mauvais-jeton-0123456789");
  await page.getByLabel("Prénom").fill(OWNER.name);
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Mot de passe (12 caractères minimum)").fill(OWNER.password);
  await page.getByLabel("Confirmer le mot de passe").fill(OWNER.password);
  await page.getByRole("button", { name: "Créer le compte" }).click();
  // (Next.js ajoute sa propre zone role="alert" vide pour annoncer les changements de page.)
  await expect(page.getByRole("alert").filter({ hasText: "Jeton d'installation incorrect." })).toBeVisible();

  await page.getByLabel("Jeton d'installation").fill(E2E_SETUP_TOKEN);
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await expect(page).toHaveURL(/\/reglages\/securite\?premiere-connexion=1$/);
  await expect(page.getByText("Dernière étape de l'installation.")).toBeVisible();

  // Tant que passkey et TOTP manquent, le cockpit renvoie vers la sécurité.
  await page.goto("/");
  await expect(page).toHaveURL(/\/reglages\/securite\?premiere-connexion=1$/);
});

test("active le second facteur TOTP avec 10 codes de récupération", async () => {
  await page.getByLabel("Mot de passe actuel").fill(OWNER.password);
  await page.getByRole("button", { name: "Activer le second facteur" }).click();
  await expect(page.getByLabel("Codes de récupération").locator("span")).toHaveCount(10);
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
  const uri = await page.getByRole("link", { name: "Ouvrir dans l'app" }).getAttribute("href");
  totpSecret = secretFromUri(uri!);

  await page.getByLabel("3. Code à 6 chiffres affiché par l'application").fill(await freshCode());
  await page.getByRole("button", { name: "Confirmer et activer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Second facteur activé." })).toBeVisible();
  await expect(page.getByText("TOTP ✓")).toBeVisible();
});

test("ajoute une passkey, ce qui ouvre la page Aujourd'hui", async () => {
  await page.getByLabel("Nom de l'appareil").fill("Chrome de test");
  await page.getByRole("button", { name: "Ajouter une passkey" }).click();
  await expect(page.getByText("Passkey « Chrome de test » ajoutée.")).toBeVisible();
  await expect(page.getByText("Dernière étape de l'installation.")).toBeHidden();

  await page.goto("/");
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
  await expect(page.getByRole("heading", { name: "Aujourd'hui", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Prochaine chose" })).toBeVisible();
  for (const panel of ["Le fil de la journée", "Notifications", "Aujourd'hui, à savoir"]) {
    await expect(page.getByRole("heading", { name: new RegExp(`^${panel}`), level: 2 })).toBeVisible();
  }
  // Plan unique 11 : zéro donnée, chaque panneau le dit au lieu de rester vide.
  await expect(page.getByRole("region", { name: /^Tâches/ }).getByText(/^Rien d'urgent/)).toBeVisible();
  await expect(page.getByRole("region", { name: /^À traiter/ }).getByText(/^Personne n'attend rien de toi/)).toBeVisible();
  // Le bloc du haut suit le moment choisi : briefing le matin, bilan le soir.
  const moments = page.getByRole("group", { name: "Moment de la journée" });
  await moments.getByRole("button", { name: "Matin" }).click();
  await expect(page.getByText(`${OWNER.name}.`, { exact: false }).first()).toBeVisible();
  await moments.getByRole("button", { name: "Soir" }).click();
  await expect(page.getByRole("heading", { name: "Bilan du jour", level: 2 })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Briefing du matin|^Bonjour/, level: 2 })).toBeHidden();
  await expectNoA11yViolations(page);

  // L'état de la machine a quitté l'accueil : Réglages › Système, par le pied du menu.
  await page.getByRole("link", { name: "Base en ligne" }).click();
  await expect(page).toHaveURL(/\/reglages\/systeme$/);
  await expect(page.getByRole("heading", { name: "Système", level: 1 })).toBeVisible();
  // 01/01/2027 : l'état en haut ; pages lentes, journal et feuille de route dans « Avancé », replié sauf page lente.
  const advanced = page.locator("details.settings-advanced");
  if ((await advanced.getAttribute("open")) === null) await advanced.locator("summary").click();
  for (const panel of ["Système", "Événements", "Contextes", "Sécurité", "Feuille de route", "Connecteurs"]) {
    await expect(page.getByRole("heading", { name: new RegExp(`^${panel}`), level: 2 })).toBeVisible();
  }
  // Journal des pages lentes : le chronomètre tourne dans le serveur construit (des réponses sont comptées), sans contenu.
  const slow = page.locator("#lenteurs");
  await expect(slow.getByRole("heading", { name: /^Pages lentes/, level: 2 })).toBeVisible();
  await expect(slow.getByText(/^[1-9]\d* réponses? mesurées? depuis le démarrage du serveur/)).toBeVisible();
  await expectNoA11yViolations(page);
});

test("la palette s'ouvre par-dessus toute la page, sur ordinateur comme sur téléphone, jamais enfermée dans le menu", async () => {
  // 01/01/2027 : « la barre de recherche en haut du menu ne marche pas ». La fenêtre était dessinée dans le menu :
  // sur téléphone elle tenait dans le menu (un pixel de moins que l'écran, mesuré ici), et un navigateur qui découpe
  // le contenu du menu (Safari, non essayé) peut l'y enfermer. Elle est maintenant posée dans la page.
  const before = page.viewportSize()!;
  for (const size of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await page.goto("/");
    if (size.width < 600) await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("button", { name: /Demande à SYLAS/ }).click();
    const dialog = page.getByRole("dialog", { name: "Recherche et commandes" });
    await expect(dialog).toBeVisible();
    const backdrop = page.locator(".palette-backdrop");
    // Le voile couvre toute la fenêtre, et la palette est posée dans la page, pas dans le menu.
    const box = (await backdrop.boundingBox())!;
    expect(Math.round(box.x)).toBe(0);
    expect(Math.round(box.y)).toBe(0);
    expect(Math.round(box.width)).toBe(size.width);
    expect(Math.round(box.height)).toBe(size.height);
    expect(await backdrop.evaluate((el) => el.parentElement === document.body)).toBe(true);
    const panel = (await dialog.boundingBox())!;
    expect(panel.width).toBeGreaterThan(Math.min(600, size.width - 40));
    await expect(page.getByRole("combobox", { name: "Rechercher dans SYLAS ou lancer une commande" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
  await page.setViewportSize(before);
  await page.goto("/");
});

test("la palette ⌘K ouvre une page et retrouve un élément sans accents", async () => {
  const pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  const item = await createItem(pool, { kind: "event", title: "Réunion budget Tigerstorm", contextId: "tigerstorm" }, "owner").finally(() =>
    pool.end(),
  );

  await page.keyboard.press("Control+k");
  const input = page.getByRole("combobox", { name: "Rechercher dans SYLAS ou lancer une commande" });
  await input.fill("journal d'ev");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/reglages\/journaux$/);
  await expect(page.getByRole("heading", { name: "Journaux de SYLAS", level: 1 })).toBeVisible();

  await page.getByRole("button", { name: /Demande à SYLAS/ }).click();
  await input.fill("reunion");
  await expect(page.getByRole("option", { name: /Réunion budget Tigerstorm/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/elements/${item.id}$`));
  await expect(page.getByRole("heading", { name: "Réunion budget Tigerstorm", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("le menu latéral : sections dépliables, puis les onglets du module", async () => {
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Navigation principale" });
  const health = menu.getByRole("button", { name: /Santé et forme/ });
  await expect(health).toHaveAttribute("aria-expanded", "false");
  await health.click();
  await expect(health).toHaveAttribute("aria-expanded", "true");
  await expectNoA11yViolations(page);
  // Échap ferme le menu et rend le focus au bouton.
  await page.keyboard.press("Escape");
  await expect(health).toHaveAttribute("aria-expanded", "false");
  await expect(health).toBeFocused();
  await health.click();
  await menu.getByRole("link", { name: "Sport", exact: true }).click();
  await expect(page).toHaveURL(/\/sport$/);
  // Menu déplié (par défaut depuis le style Givre, ADR 0057) : la section de la page est ouverte d'office et
  // désigne le module ; elle se replie et se rouvre au clic. Puis les pages du module sont en onglets.
  const current = menu.getByRole("button", { name: /Santé et forme \(section de la page\)/ });
  await expect(current).toHaveAttribute("aria-expanded", "true");
  await expect(menu.getByRole("link", { name: "Sport", exact: true })).toHaveAttribute("aria-current", "true");
  await current.click();
  await expect(current).toHaveAttribute("aria-expanded", "false");
  const tabs = page.getByRole("navigation", { name: "Sport" });
  await tabs.getByRole("link", { name: "Salle", exact: true }).click();
  await expect(page).toHaveURL(/\/sport\/salle$/);
  await expect(tabs.getByRole("link", { name: "Salle", exact: true })).toHaveAttribute("aria-current", "page");

  // Le plan du Homestead s'ouvre directement sur un réseau depuis le menu.
  await menu.getByRole("button", { name: /^Maison/ }).click();
  await menu.getByRole("link", { name: "Électricité" }).click();
  await expect(page).toHaveURL(/\/homestead\/plan\?vue=electricite$/);
  await expect(page.getByRole("group", { name: "Vue" }).getByRole("button", { name: "Électricité" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("se reconnecte avec la passkey, sans email ni mot de passe", async () => {
  await signOutWithPalette();
  await page.goto("/");
  await expect(page).toHaveURL(/\/connexion$/);
  await page.getByRole("button", { name: "Se connecter avec une passkey" }).click();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
  await expect(page.getByRole("heading", { name: "Aujourd'hui", level: 1 })).toBeVisible();
});

test("se reconnecte avec le mot de passe, toujours suivi du code TOTP", async () => {
  test.setTimeout(90_000);
  await signOutWithPalette();
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Utiliser le mot de passe et le code de secours" }).click();
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Mot de passe").fill(OWNER.password);
  await page.getByRole("button", { name: "Continuer" }).click();

  const code = page.getByLabel("Code à 6 chiffres de l'application d'authentification");
  await expect(code).toBeVisible();
  // Le mot de passe seul n'ouvre rien : le cockpit renvoie encore vers la connexion.
  const response = await page.request.get("/api/auth/get-session");
  expect(await response.json()).toBeNull();

  await code.fill(await freshCode());
  await page.getByRole("button", { name: "Valider" }).click();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
});

test("garde l'installation fermée et expose une santé sans donnée", async () => {
  const again = await page.request.post("/api/installation", {
    headers: { origin: E2E_BASE_URL },
    data: { token: E2E_SETUP_TOKEN, name: "Intrus", email: "intrus@example.test", password: "mot-de-passe-intrus" },
  });
  expect(again.status()).toBe(409);
  const signUp = await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: E2E_BASE_URL },
    data: { name: "Intrus", email: "intrus@example.test", password: "mot-de-passe-intrus" },
  });
  expect(signUp.status()).toBe(404);
  const csrf = await page.request.post("/api/installation", { headers: { origin: "https://pirate.example" }, data: {} });
  expect(csrf.status()).toBe(403);

  const health = await page.request.get("/api/health");
  expect(health.status()).toBe(200);
  // Aucun worker ne tourne pendant les tests : la santé le signale sans rien révéler d'autre.
  expect(await health.json()).toEqual({ status: "ok", database: "ok", worker: "stale" });

  const home = await page.request.get("/connexion");
  const csp = home.headers()["content-security-policy"] ?? "";
  expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  expect(home.headers()["x-frame-options"]).toBe("DENY");
  expect(home.headers()["x-content-type-options"]).toBe("nosniff");
});

// ── Lot 1 · Agenda et tâches ──────────────────────────────────────────────

test("tâches : saisie rapide en français, vues et case à cocher", async () => {
  await page.goto("/taches");
  await expect(page.getByRole("heading", { name: "Tâches", level: 1 })).toBeVisible();
  const input = page.getByLabel("Nouvelle tâche");
  await input.fill("Payer la facture d'eau aujourd'hui 18h #perso !haute");
  await expect(page.getByText("« Payer la facture d'eau »", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Ajouter" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Tâche ajoutée." })).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: "Payer la facture d'eau" });
  await expect(row.getByText("Aujourd'hui 18:00")).toBeVisible();
  await expect(row.getByText("Perso")).toBeVisible();
  await expectNoA11yViolations(page);

  await input.fill("Préparer le budget du club ~45min #tigerstorm");
  await page.getByRole("button", { name: "Ajouter" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Tâche ajoutée." })).toBeVisible();

  await row.getByRole("button", { name: "Marquer « Payer la facture d'eau » comme faite" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Payer la facture d'eau" })).toHaveCount(0);
  await page.getByRole("link", { name: "Faites" }).click();
  await expect(page.getByRole("link", { name: "Payer la facture d'eau" })).toBeVisible();
  // La vue « Faites » montre le rythme : les tâches faites par semaine, en barres, avec leurs valeurs en tableau.
  const rhythm = page.getByRole("region", { name: "Rythme" });
  await expect(rhythm.getByRole("img", { name: /Tâches faites par semaine/ })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("link", { name: /Par contexte/ }).click();
  await expect(page.getByRole("heading", { name: "TIGERSTORM", level: 3 })).toBeVisible();
});

test("projets : création, tâche par rubrique, fiche de tâche", async () => {
  await page.goto("/taches/projets");
  await openOnly(page, "Nouveau projet");
  await page.getByRole("textbox", { name: "Nouveau projet" }).fill("Saison de test");
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await page.getByRole("link", { name: "Saison de test" }).click();
  await expect(page.getByRole("heading", { name: "Saison de test", level: 1 })).toBeVisible();
  await page.getByLabel("Nouvelle tâche du projet").fill("Réserver la salle");
  await page.getByLabel("Rubrique (facultatif)").fill("Logistique");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "LOGISTIQUE", level: 3 })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole("link", { name: "Réserver la salle" }).click();
  await expect(page.getByRole("heading", { name: "Réserver la salle", level: 1 })).toBeVisible();
  await page.getByLabel("Nouvelle sous-tâche").fill("Appeler le gestionnaire");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByRole("link", { name: "Appeler le gestionnaire" })).toBeVisible();
  await page.getByLabel("Échéance", { exact: true }).fill("2030-01-15");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Tâche enregistrée." })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("tâche détaillée : projet, échéance, sous-tâches, puis les chiffres", async () => {
  await page.goto("/taches");
  await page.getByText("Tâche détaillée : projet, personnes, sous-tâches…").click();
  const form = page.getByRole("form", { name: "Tâche détaillée" });
  await form.getByLabel("Titre").fill("Monter le dossier de salle");
  // Le nom accessible d'un menu enveloppé par son libellé contient ses options : on vise le champ.
  await form.locator('select[name="projectId"]').selectOption({ label: "Saison de test" });
  await form.getByLabel("Temps requis").selectOption("90");
  await form.getByRole("button", { name: "+ Ajouter une sous-tâche" }).click();
  await form.getByLabel("Sous-tâche 1").fill("Demander le devis");
  await form.getByRole("button", { name: "+ Ajouter une sous-tâche" }).click();
  await form.getByLabel("Sous-tâche 2").fill("Signer la convention");
  await expectNoA11yViolations(page);
  await form.getByRole("button", { name: "Créer la tâche" }).click();
  await expect(form.getByRole("status").filter({ hasText: "Tâche créée." })).toBeVisible();
  // Le formulaire se vide pour la suivante.
  await expect(form.getByLabel("Titre")).toHaveValue("");
  await expect(form.getByLabel("Sous-tâche 1")).toHaveCount(0);

  const kpis = page.getByRole("region", { name: "Chiffres" });
  await expect(kpis.getByText("Temps restant estimé")).toBeVisible();
  await kpis.getByText("Par projet", { exact: true }).click();
  await expect(kpis.getByRole("rowheader", { name: "Saison de test" })).toBeVisible();

  await page.goto("/taches?vue=contextes");
  await page.getByRole("link", { name: "Monter le dossier de salle" }).click();
  await expect(page.getByText("Demander le devis")).toBeVisible();
  await expect(page.getByText("Signer la convention")).toBeVisible();
});

test("agenda : événement créé dans SYLAS et tâche placée dans un créneau au clavier", async () => {
  // Un calendrier modifiable, comme après « Connecter Apple Calendar » (sans iCloud pendant les tests).
  const pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  await withTransaction(pool, async (client) => {
    await client.query(`INSERT INTO connectors (id, kind, label, enabled) VALUES ('e2e-agenda', 'demo-calendar', 'Agenda e2e', false)`);
    await syncCalendarList(
      client,
      "e2e-agenda",
      [{ url: "https://calendrier.example.test/e2e/", displayName: "Agenda e2e", color: null, ctag: null }],
      {
        writable: true,
        actor: "system",
      },
    );
  }).finally(() => pool.end());

  await page.goto("/agenda");
  await expect(page.getByRole("heading", { name: "Agenda", level: 1 })).toBeVisible();
  // Plan unique 13 : « + Nouvel événement » ouvre la fenêtre de l'agenda, sur place.
  await page.getByRole("button", { name: "+ Nouvel événement" }).click();
  await expect(page.getByRole("dialog", { name: "Nouvel événement" })).toBeVisible();
  // La fenêtre prend le titre tapé : on la vise ensuite sans son nom.
  const draft = page.getByRole("dialog");
  await draft.getByLabel("Titre").fill("Réunion e2e");
  // Douze heures loin de maintenant, le même jour : une réunion à 10 h « en cours » pendant la suite
  // captait le mémo dicté du lot 7 quand les tests tournaient entre 10 h et 11 h.
  // Jamais entre 5 h et 9 h non plus : elle chevaucherait la période de flow de 6 h à 8 h du test suivant,
  // et la tâche rangée dans la bande n'aurait plus la place qu'axe exige (le soir, de 18 h à 20 h UTC).
  const twelveHoursAway = Math.min(22, (new Date().getHours() + 12) % 24);
  const hour = twelveHoursAway >= 5 && twelveHoursAway < 9 ? 11 : twelveHoursAway;
  const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;
  await draft.getByLabel("Heure de début").fill(hh(hour));
  await draft.getByLabel("Heure de fin").fill(hh(hour + 1));
  await draft.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const event = page.getByRole("link", { name: /Réunion e2e/ }).first();
  await expect(event).toBeVisible();
  await expectNoA11yViolations(page);

  // Le carnet : un tiroir discret, fermé par défaut ; « Choisir » donne le jour, l'heure et la durée.
  await page.getByRole("button", { name: /^Carnet/ }).click();
  const task = page.getByRole("listitem").filter({ hasText: "Préparer le budget du club" });
  await task.getByRole("button", { name: /^Choisir/ }).click();
  await task.getByLabel("Heure (facultatif)").fill("14:00");
  await task.getByRole("button", { name: "Placer dans l'agenda" }).click();
  await expect(page.getByRole("status").filter({ hasText: /placée le/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Préparer le budget du club/ }).first()).toBeVisible();

  // Une tâche planifiée ne ressemble pas à un rendez-vous, et se retrouve dans l'onglet « Dans l'agenda » du carnet.
  const taskBlock = page.locator('.week-col .event[data-kind="task"]', { hasText: "Préparer le budget du club" });
  await expect(taskBlock).toBeVisible();
  await expect(page.locator('.week-col .event[data-kind="event"]', { hasText: "Réunion e2e" })).toBeVisible();
  const carnet = page.getByRole("complementary", { name: "Carnet" });
  await carnet.getByRole("tab", { name: /^Dans l'agenda · \d+$/ }).click();
  const placedRow = carnet.getByRole("listitem").filter({ hasText: "Préparer le budget du club" });
  await expect(placedRow).toContainText("14:00 · créneau");
  await expect(placedRow.getByRole("link", { name: /^Voir/ })).toHaveAttribute(
    "href",
    /\/agenda\?vue=jour&jour=\d{4}-\d{2}-\d{2}#tache-[0-9a-f-]{36}$/,
  );
  // « Voir » entoure la tâche sur place quand elle est déjà à l'écran.
  await placedRow.getByRole("link", { name: /^Voir/ }).click();
  await expect(page.locator(".week-col .event-task[data-target]", { hasText: "Préparer le budget du club" })).toBeVisible();
  await carnet.getByRole("searchbox", { name: "Chercher une tâche" }).fill("zzz");
  await expect(carnet.getByText("Aucune tâche placée ne contient « zzz ».")).toBeVisible();
  await carnet.getByRole("searchbox", { name: "Chercher une tâche" }).fill("");
  await expectNoA11yViolations(page);
  await carnet.getByRole("tab", { name: /^À placer/ }).click();
  await page.getByRole("button", { name: "Fermer le carnet" }).click();
  // Le filtre cache, sans rien relire.
  const showing = page.getByRole("group", { name: "Afficher" });
  await showing.getByRole("button", { name: "Événements" }).click();
  await expect(taskBlock).toBeHidden();
  await expect(page.locator('.week-col .event[data-kind="event"]', { hasText: "Réunion e2e" })).toBeVisible();
  await showing.getByRole("button", { name: "Tâches" }).click();
  await expect(taskBlock).toBeVisible();
  await expect(page.locator('.week-col .event[data-kind="event"]', { hasText: "Réunion e2e" })).toBeHidden();
  await showing.getByRole("button", { name: "Tout" }).click();
  const checks = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  // La case du bloc coche la tâche (elle reste à sa place, verte et barrée), et la décoche.
  const check = page.locator(".week-col .event-task", { hasText: "Préparer le budget du club" }).getByRole("button", { name: /^Faite : / });
  await check.click();
  await expect(check).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(
      async () =>
        (await checks.query(`SELECT t.status FROM tasks t JOIN items i ON i.id = t.item_id WHERE i.title = 'Préparer le budget du club'`))
          .rows[0]?.status,
    )
    .toBe("done");
  await expect(check).toBeEnabled();
  await check.click();
  await expect
    .poll(
      async () =>
        (await checks.query(`SELECT t.status FROM tasks t JOIN items i ON i.id = t.item_id WHERE i.title = 'Préparer le budget du club'`))
          .rows[0]?.status,
    )
    .toBe("todo");
  // Une tâche « ce jour-là, sans heure » a sa ligne dans « Journée », avec sa case.
  await page.getByRole("button", { name: /^Carnet/ }).click();
  const dayTask = page
    .getByRole("complementary", { name: "Carnet" })
    .getByRole("listitem")
    .filter({ hasText: "Monter le dossier de salle" });
  await dayTask.getByRole("button", { name: /^Choisir/ }).click();
  await dayTask.getByRole("button", { name: "À faire ce jour-là" }).click();
  await expect(page.getByRole("status").filter({ hasText: /à faire le/ })).toBeVisible();
  await expect(page.locator(".week-allday-cell .event-task", { hasText: "Monter le dossier de salle" })).toBeVisible();
  // Remise au carnet pour la suite des parcours.
  await checks.query(`UPDATE tasks t SET planned_on = NULL FROM items i WHERE i.id = t.item_id AND i.title = 'Monter le dossier de salle'`);
  await checks.end();
  await page.getByRole("button", { name: "Fermer le carnet" }).click();

  // Un clic ouvre la fenêtre de l'événement ; sa fiche complète est à un lien.
  await event.click();
  await page.getByRole("dialog", { name: "Réunion e2e" }).getByRole("link", { name: "Ouvrir la fiche complète" }).click();
  await expect(page.getByRole("heading", { name: "Réunion e2e", level: 1 })).toBeVisible();
  await expect(page.getByText("Création en cours d'envoi")).toBeVisible();
  await page.getByRole("textbox", { name: "Tâche", exact: true }).fill("Imprimer l'ordre du jour");
  await page.getByRole("button", { name: "Ajouter la tâche" }).click();
  await expect(page.getByRole("link", { name: "Imprimer l'ordre du jour" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("agenda : période de flow créée, tâche du carnet rangée dedans au clavier", async () => {
  await page.goto("/agenda");
  const flow = page.getByRole("region", { name: "Périodes de flow" });
  await flow.getByLabel("Nom").fill("Écriture e2e");
  // Tous les jours : la période a lieu aujourd'hui, quel que soit le jour du test.
  for (const day of ["Sam", "Dim"]) await flow.getByRole("checkbox", { name: day }).check();
  await flow.getByLabel("Début").fill("06:00");
  await flow.getByLabel("Fin").fill("08:00");
  await flow.getByRole("button", { name: "Créer la période" }).click();
  await expect(flow.getByRole("status").filter({ hasText: "Période créée." })).toBeVisible();
  await expect(flow.getByText("tous les jours, 06:00–08:00")).toBeVisible();

  // L'option porte aussi la durée estimée (« ~1 h 30 ») : on la vise par son texte, puis sa valeur.
  const picker = flow.getByLabel("Ajouter une tâche du carnet").first();
  const option = picker.locator("option", { hasText: "Monter le dossier de salle" });
  await picker.selectOption((await option.getAttribute("value"))!);
  await flow
    .getByRole("button", { name: /^Ranger/ })
    .first()
    .click();
  await expect(flow.getByRole("status").filter({ hasText: "Tâche rangée" })).toBeVisible();
  // Une bande par jour de la semaine : la tâche est dans celle d'aujourd'hui, et seulement là.
  const bands = page.getByRole("group", { name: /Période de flow « Écriture e2e »/ });
  await expect(bands.getByRole("link", { name: "Monter le dossier de salle" })).toHaveCount(1);
  // Rangée, elle quitte le carnet (elle a maintenant un jour).
  await page.getByRole("button", { name: /^Carnet/ }).click();
  await expect(page.getByRole("complementary", { name: "Carnet" }).getByText("Monter le dossier de salle")).toHaveCount(0);
  // … et se retrouve dans « Dans l'agenda », avec sa période.
  await page
    .getByRole("complementary", { name: "Carnet" })
    .getByRole("tab", { name: /^Dans l'agenda/ })
    .click();
  await expect(
    page.getByRole("complementary", { name: "Carnet" }).getByRole("listitem").filter({ hasText: "Monter le dossier de salle" }),
  ).toContainText("période de flow « Écriture e2e »");
  await page.getByRole("button", { name: "Fermer le carnet" }).click();
  // La grille défile selon l'heure : la bande peut être à moitié hors de vue, ce qu'axe compte comme une cible cachée.
  await bands.getByRole("link", { name: "Monter le dossier de salle" }).scrollIntoViewIfNeeded();
  await expectNoA11yViolations(page);

  // Glissée de la semaine vers le carnet, elle y revient (sans jour, hors de la période).
  await bands.getByRole("link", { name: "Monter le dossier de salle" }).dragTo(page.getByRole("button", { name: /^Carnet/ }));
  const carnet = page.getByRole("complementary", { name: "Carnet" });
  await expect(carnet.getByText("« Monter le dossier de salle » est revenue au carnet.")).toBeVisible();
  await expect(carnet.getByRole("link", { name: "Monter le dossier de salle" })).toBeVisible();
  await expect(bands.getByRole("link", { name: "Monter le dossier de salle" })).toHaveCount(0);
  await page.getByRole("button", { name: "Fermer le carnet" }).click();

  // Rangée à nouveau, au clavier cette fois, puis sortie de la période par son bouton.
  const again = flow.getByLabel("Ajouter une tâche du carnet").first();
  await again.selectOption((await again.locator("option", { hasText: "Monter le dossier de salle" }).getAttribute("value"))!);
  await flow
    .getByRole("button", { name: /^Ranger/ })
    .first()
    .click();
  await expect(bands.getByRole("link", { name: "Monter le dossier de salle" })).toHaveCount(1);
  await flow.getByRole("button", { name: "Retirer « Monter le dossier de salle » de la période" }).click();
  await expect(flow.getByRole("status").filter({ hasText: "Tâche sortie de la période." })).toBeVisible();
  await expect(bands.getByRole("link", { name: "Monter le dossier de salle" })).toHaveCount(0);
});

test("agenda : une date d'une série se supprime seule", async () => {
  // Une série hebdomadaire dans le calendrier modifiable du test précédent, comme reçue d'Apple Calendar.
  const pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  const today = localDate();
  const { id, second } = await withTransaction(pool, async (client) => {
    const event = await createLocalEvent(
      client,
      { title: "Atelier hebdo (e2e)", startDate: today, startTime: "07:00", endTime: "08:00" },
      "owner",
    );
    const ics = (
      await client.query<{ ics: string }>(`SELECT ics FROM calendar_events WHERE item_id = $1`, [event.id])
    ).rows[0]!.ics.replace(/(DTEND[^\r\n]*\r\n)/, "$1RRULE:FREQ=WEEKLY;COUNT=4\r\n");
    await client.query(`UPDATE calendar_events SET ics = $2, recurring = true WHERE item_id = $1`, [event.id, ics]);
    await recomputeOccurrences(client, event.id, ics);
    const dates = (
      await client.query<{ starts_at: Date }>(`SELECT starts_at FROM calendar_occurrences WHERE event_item_id = $1 ORDER BY starts_at`, [
        event.id,
      ])
    ).rows;
    expect(dates).toHaveLength(4);
    return { id: event.id, second: dates[1]!.starts_at };
  });

  // Ouverte depuis l'agenda sur sa deuxième date : c'est celle qui est proposée.
  await page.goto(`/agenda/evenements/${id}?occurrence=${second.toISOString()}`);
  await expect(page.getByRole("heading", { name: "Atelier hebdo (e2e)", level: 1 })).toBeVisible();
  const remove = page.getByRole("group", { name: "Supprimer" });
  await expect(remove.getByLabel("Date de la série")).toHaveValue(second.toISOString());
  await expect(remove.getByRole("radio", { name: "Cette date seulement" })).toBeChecked();
  await expectNoA11yViolations(page);
  await remove.getByRole("button", { name: "Supprimer cette date" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Date supprimée de la série" })).toBeVisible();
  await expect.poll(async () => (await pool.query(`SELECT 1 FROM calendar_occurrences WHERE event_item_id = $1`, [id])).rowCount).toBe(3);
  await expect(remove.getByLabel("Date de la série").locator("option")).toHaveCount(3);
  await pool.end();
});

test("agenda : un conflit avec Apple Calendar montre les deux versions et se tranche", async () => {
  // Une modification faite dans SYLAS pendant que l'iPhone modifiait le même événement, comme après un envoi refusé (412).
  const pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  const event = await createLocalEvent(
    pool,
    // Après-demain, pas aujourd'hui : un mémo dicté vers 19 h (lot 7) se rangerait sinon dans ce dîner.
    { title: "Dîner (e2e)", startDate: addDays(localDate(), 2), startTime: "19:00", endTime: "21:00" },
    "owner",
  );
  const mine = (await pool.query<{ ics: string }>(`SELECT ics FROM calendar_events WHERE item_id = $1`, [event.id])).rows[0]!.ics;
  await pool.query(
    `UPDATE calendar_outbox SET status = 'conflict', last_error = 'modified_remotely', operation = 'update', processed_at = now()
      WHERE event_item_id = $1`,
    [event.id],
  );
  await pool.query(`UPDATE calendar_events SET ics = $2, sync_state = 'synced' WHERE item_id = $1`, [
    event.id,
    mine.replace("SUMMARY:Dîner (e2e)", "SUMMARY:Dîner chez les voisins (e2e)"),
  ]);

  await page.goto(`/agenda/evenements/${event.id}`);
  const panel = page.getByRole("region", { name: "Conflit avec Apple Calendar" });
  const title = panel.getByRole("row", { name: /Titre/ });
  await expect(title).toContainText("Dîner chez les voisins (e2e)");
  await expect(title).toContainText("Dîner (e2e)");
  await expectNoA11yViolations(page);
  await panel.getByRole("button", { name: "Garder la version d'Apple Calendar" }).click();
  await expect(page.getByRole("region", { name: "Conflit avec Apple Calendar" })).toHaveCount(0);
  expect((await pool.query(`SELECT last_error FROM calendar_outbox WHERE event_item_id = $1`, [event.id])).rows[0]).toEqual({
    last_error: "resolved_theirs",
  });
  await pool.end();
});

test("raccourci iOS : jeton montré une fois, capture rangée « à trier »", async () => {
  await page.goto("/reglages/raccourcis");
  await page.getByLabel("Nom de l'appareil").fill("iPhone e2e");
  await page.getByRole("button", { name: "Créer un jeton" }).click();
  const token = (await page.locator("code.token").textContent())!.trim();
  expect(token).toMatch(/^sylas_cap_/);
  await expectNoA11yViolations(page);

  const refused = await page.request.post("/api/capture", {
    headers: { authorization: "Bearer sylas_cap_inconnu" },
    data: { text: "Intrus" },
  });
  expect(refused.status()).toBe(401);
  const captured = await page.request.post("/api/capture", {
    headers: { authorization: `Bearer ${token}` },
    data: { text: "Appeler le garage demain 9h" },
  });
  expect(captured.status()).toBe(201);
  expect((await captured.json()).message).toMatch(/^C'est noté : Appeler le garage pour .+ à 09 h 00\.$/);

  await page.getByRole("button", { name: "J'ai copié le jeton" }).click();
  await expect(page.locator("code.token")).toHaveCount(0);
  await page.goto("/taches?vue=a-trier");
  await expect(page.getByRole("link", { name: "Appeler le garage" })).toBeVisible();
});

test("casquettes du 17/12 : sous-casquettes de Perso et jours spéciaux dans la semaine", async () => {
  await page.goto("/reglages/contextes");
  await expect(page.getByLabel("Casquette mère de Couple")).toHaveValue("perso");
  await expect(page.getByLabel("Casquette mère de Sport")).toHaveValue("");
  await expectNoA11yViolations(page);

  // La semaine de Noël : jour férié et fête religieuse en tête de journée, calculés par SYLAS.
  await page.goto("/agenda?semaine=2026-12-21");
  const week = page.getByRole("region", { name: "Semaine" });
  await expect(week.getByText("Jour férié : Noël")).toBeVisible();
  await expect(week.getByText("Fête religieuse : Veille de Noël")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("réglages de l'agenda et des tâches accessibles", async () => {
  for (const [path, title] of [
    ["/reglages/agenda", "Agenda"],
    ["/reglages/taches", "Tâches"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expectNoA11yViolations(page);
  }
  await expect(page.getByText("Match Tigerstorm", { exact: true })).toBeVisible();
});

test("ce qui n'est pas passé : deux connecteurs en échec listés, relancés un par un puis tous, signalés sur Aujourd'hui", async () => {
  const pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  try {
    // Deux connecteurs fictifs en échec ; le second a dépassé trois échecs.
    await pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, status, last_success_at, last_error, consecutive_failures) VALUES
         ('e2e-panne-a', 'demo-panne', 'Banque fictive', true, 'error', now() - interval '3 days', 'Le service n''a pas répondu.', 1),
         ('e2e-panne-b', 'demo-panne', 'Agenda fictif', true, 'error', now() - interval '1 day', 'Le service n''a pas répondu.', 4)`,
    );
    await page.goto("/");
    const facts = page.getByRole("region", { name: /^Aujourd'hui, à savoir/ });
    await expect(facts.getByText(/sources ne sont pas passées \(.*Banque fictive/)).toBeVisible();
    await facts.getByRole("link", { name: /^Relancer/ }).click();
    await expect(page).toHaveURL(/\/connecteurs#pas-passe$/);

    const block = page.getByRole("region", { name: /^Ce qui n'est pas passé/ });
    await expect(block.getByRole("listitem")).toHaveCount(2);
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/pas-passe.png`, fullPage: true });
    await block.getByRole("button", { name: "Relancer Banque fictive" }).click();
    await expect(block.getByText("Relance demandée : SYLAS s'en charge dans la minute et reprend où il s'était arrêté.")).toHaveCount(1);
    await block.getByRole("button", { name: "Tout relancer" }).click();
    await expect(block.getByText(/^Relance demandée/)).toHaveCount(2);
    const asked = await pool.query(
      `SELECT count(*)::int AS n FROM connectors WHERE id LIKE 'e2e-panne-%' AND sync_requested_at IS NOT NULL`,
    );
    expect(asked.rows[0].n).toBe(2);
  } finally {
    await pool.query(`DELETE FROM connectors WHERE id LIKE 'e2e-panne-%'`);
    await pool.end();
  }
  // Plus rien en échec : le bloc et la ligne d'Aujourd'hui disparaissent.
  await page.goto("/connecteurs");
  await expect(page.getByRole("region", { name: /^Ce qui n'est pas passé/ })).toHaveCount(0);
});
