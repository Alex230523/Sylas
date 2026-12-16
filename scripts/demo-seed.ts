/**
 * npm run demo:seed — données de démonstration pour le développement et la CI.
 *
 * Tout est FICTIF (source « demo », domaines example.test) :
 * - quelques éléments des modules à venir (organisation, objectif) ;
 * - lot 1 : un agenda de démonstration (connecteur coupé, deux calendriers
 *   locaux), des événements de la semaine, un projet et des tâches dans
 *   toutes les vues (aujourd'hui, à trier, en attente, un jour…) ;
 * - lot 2 : une boîte mail de démonstration (connecteur coupé) avec des mails
 *   déjà triés, un colis, une demande d'utilisateur de Prêt, une application
 *   de démonstration dans le méga hub, le briefing du jour, le digest des
 *   newsletters, une conversation avec l'assistant et une proposition à
 *   valider, et les règles du centre d'automatisations ;
 * - lot 3 : deux personnes et une organisation dans le CRM (sans iCloud), un
 *   échange noté, deux lignes de courses ; si SYLAS_ENCRYPTION_KEYS est là
 *   (chiffrement obligatoire), deux traitements et une carte d'identité qui
 *   expire bientôt dans le coffre ;
 * - lot 4 : un budget « Perso (démo) » (connecteur coupé : aucun Actual
 *   derrière), lu par le vrai code de synchro depuis un budget en mémoire :
 *   comptes, catégories, six mois de transactions dont un abonnement, une
 *   proposition de Claude, un classement fait seul, un dépassement ;
 * - lot 5 : une rotation A/B/C, trois semaines de séances « reçues d'Apple
 *   Santé » (passées au vrai code de réception), un vélo avec un entretien
 *   bientôt dû, des chaussures, deux objectifs, une compétence, trois
 *   habitudes cochées ; avec la clé de chiffrement, deux semaines de mesures
 *   (nuit courte ce matin : version allégée proposée) et six jours de journal ;
 * - lot 6 : un voyage passé à Lisbonne (étapes, billets, carnet), un voyage au
 *   Japon à préparer (checklist, budget), une idée de voyage, des billets de
 *   sortie, une bucket list avec une ligne cochée, trois objectifs de
 *   l'année, un trophée à soi et ceux gagnés seuls (« Trophées
 *   automatiques »), le récap de l'année et l'idée du mois. Sans Immich :
 *   pas de photos ;
 * - lot 7 : des notes (dont une épinglée qui en mentionne une autre, et un
 *   modèle), des citations, un Homestead (espaces sur les quatre systèmes,
 *   éléments, plantes et la tâche du potager du mois), des critères et trois
 *   annonces de terrain, dont une notée ;
 * - lot 8 : une bibliothèque (un livre lu, un en cours, un à lire, un en
 *   wishlist), des objets rangés par pièce (dont une garantie qui finit
 *   bientôt), deux envies, un livre prêté et un objet prêté en retard. Sans
 *   Open Library : pas de couvertures ;
 * - lot 9 : une maison de démonstration (copie d'appareils par pièce, avec
 *   des scènes, Home Assistant marqué coupé : aucun serveur derrière) et des
 *   lectures Streameo (deux profils, un film à reprendre, un historique) ;
 * - lot 12 : « Chez moi » (un appartement, un salon et un bureau, deux
 *   meubles) et une salle de lecture au Homestead ; une quinzaine de livres
 *   avec leur genre (deux propositions à valider), rangés par le pré-tri dans
 *   les deux maisons ;
 * - lot 14B : deux sponsors, deux subsides et des journées de coach pour
 *   Tigerstorm, trois versements pour Prêt (fenêtres des projets).
 *
 * Rejouable sans doublon (identifiants externes). Refuse de tourner en production.
 */
import pg from "pg";
import { databaseUrl } from "../src/lib/env";
import { withTransaction } from "../src/lib/db";
import { upsertExternalItem } from "../src/lib/items/items";
import { linkItems } from "../src/lib/items/links";
import type { ItemKind } from "../src/lib/items/kinds";
import type { Relation } from "../src/lib/items/relations";
import { addDays, localDate, zonedTimeToInstant } from "../src/lib/time";
import { syncCalendarList } from "../src/domains/calendar/calendars";
import { applyRemoteObject } from "../src/domains/calendar/events";
import { buildEventObject } from "../src/domains/calendar/ics";
import { createProject } from "../src/domains/tasks/projects";
import { createTask, type TaskInput } from "../src/domains/tasks/tasks";
import { applyRemoteMessage } from "../src/domains/mail/mailbox";
import type { MailType, NormalizedMessage } from "../src/domains/mail/message";
import { upsertParcelFromMail, type ParcelExtract } from "../src/domains/mail/parcels";
import { recordMailRequest } from "../src/domains/hub/requests";
import { replaceMetrics, upsertHubTask, type AppContext } from "../src/domains/hub/sync";
import { saveBriefing } from "../src/domains/assistant/briefings";
import { createProposal } from "../src/domains/assistant/proposals";
import { syncBuiltinRules } from "../src/automations/store";
import { encryptionKeyring } from "../src/lib/env";
import type { Keyring } from "../src/lib/crypto/field-encryption";
import { matchName } from "../src/domains/crm/format";
import { createPerson } from "../src/domains/crm/people";
import { addInteractionNote } from "../src/domains/crm/interactions";
import { createTreatment } from "../src/domains/health/treatments";
import { addShoppingItem } from "../src/domains/health/shopping";
import { storeInVault } from "../src/domains/documents/documents";
import { pullBudget } from "../src/domains/finances/sync";
import type { ActualBudgetSession, ActualTransaction } from "../src/domains/finances/remote";
import { ingestHealthExport } from "../src/domains/sport/apple-health";
import { addMaintenance, listEquipment, saveEquipment } from "../src/domains/sport/equipment";
import { awardMedals, createGoal, evaluateGoals, listGoals, noteRecords } from "../src/domains/sport/goals";
import { parseHealthExport } from "../src/domains/sport/health-export";
import { createRoutine, createSkill, listRoutines, listSkills, setSkillStep, updateSportSettings } from "../src/domains/sport/plan";
import { computeAndStoreReadiness } from "../src/domains/sport/readiness-store";
import { listWorkouts, upsertHealthWorkouts } from "../src/domains/sport/workouts";
import { autoCheckHabits, checkHabit, createHabit, listHabits } from "../src/domains/journal/habits";
import { isWritten, saveEntry } from "../src/domains/journal/entries";
import { createTrip, addStop } from "../src/domains/travel/trips";
import { saveJournal } from "../src/domains/travel/journal";
import { createTicket } from "../src/domains/halloffame/tickets";
import { addBucketItem, setBucketDone } from "../src/domains/halloffame/bucket";
import { createLifeGoal } from "../src/domains/halloffame/goals";
import { createTrophy } from "../src/domains/halloffame/trophies";
import { yearStats, saveYearRecap } from "../src/domains/halloffame/recap";
import { fallbackIdea, getMonthlyIdea, ideaCandidates, saveMonthlyIdea } from "../src/domains/halloffame/ideas";
import { trophySweep } from "../src/automations/memory-reminders";
import { nodes } from "../src/domains/notes/doc";
import { createNote, updateNote } from "../src/domains/notes/notes";
import { createQuote } from "../src/domains/notes/quotes";
import { createElement, createSpace, listSpaces, updateSpace } from "../src/domains/homestead/spaces";
import { addLevel, createPart, getTerrain, saveRelief, updateHomeTerrain } from "../src/domains/homestead/plan";
import { updateShelf, listShelves } from "../src/domains/homestead/furniture";
import { applyShelving, placeItem } from "../src/domains/inventory/library";
import { recordGenreProposal } from "../src/domains/inventory/genres";
import type { Binding, BookGenre } from "../src/domains/inventory/library-format";
import { createFlow, createHeatOption, createLine } from "../src/domains/homestead/plan-networks";
import { createMaintenance } from "../src/domains/homestead/maintenance";
import { flatRelief } from "../src/domains/homestead/plan-geometry";
import { createPlant, gardenReminders } from "../src/domains/homestead/plants";
import { createListing, saveCriteria, updateListing } from "../src/domains/homestead/land";
import { captureFind, createFind, recordProposal } from "../src/domains/homestead/finds";
import { createBook } from "../src/domains/inventory/books";
import { createObject } from "../src/domains/inventory/objects";
import { createWish } from "../src/domains/inventory/wishes";
import { openLoan } from "../src/domains/inventory/loans";
import { replaceSnapshot, updateHomeSettings } from "../src/domains/home/entities";
import { ingestPlayback } from "../src/domains/streameo/watch";
import { createAllowance, createFunding, createPayout } from "../src/domains/business/business";

if (process.env.NODE_ENV === "production" && !process.argv.includes("--force")) {
  console.error("demo:seed refuse de tourner en production (données fictives).");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: databaseUrl(), application_name: "sylas-demo-seed" });
const today = localDate();

// ── Éléments sans fiche métier (objectifs) et une organisation, rattachée au CRM (lot 3) ──
const items: { key: string; kind: ItemKind; title: string; summary?: string; contextId: string; occurredAt?: Date }[] = [
  { key: "federation", kind: "organization", title: "Fédération (démo)", contextId: "tigerstorm" },
  { key: "atom", kind: "goal", title: "Atom Run 8 km", summary: "Objectif 4:20/km (exemple).", contextId: "perso" },
];

// ── Lot 1 : agenda de démonstration ──────────────────────────────────────
const DEMO_CONNECTOR = "demo-agenda";
const calendars = [
  { url: "https://calendrier.example.test/demo/perso/", displayName: "Démo · Perso", contextId: "perso" },
  { url: "https://calendrier.example.test/demo/club/", displayName: "Démo · Club", contextId: "tigerstorm" },
];
const events = [
  { key: "entrainement", calendar: 1, title: "Entraînement Tigerstorm", day: 1, start: "10:00", end: "12:00", location: "Salle (démo)" },
  { key: "match", calendar: 1, title: "Match vs Équipe B", day: 5, start: "14:00", end: "16:00" },
  { key: "dentiste", calendar: 0, title: "Dentiste", day: 0, start: "16:00", end: "16:30" },
  { key: "partenaires", calendar: 0, title: "Point partenaires Volte", day: 1, start: "14:00", end: "15:00" },
  { key: "conge", calendar: 0, title: "Congé", day: 3, allDay: true },
];

// ── Lot 1 : projet et tâches ─────────────────────────────────────────────
const tasks: { key: string; input: TaskInput; link?: { to: string; relation: Relation } }[] = [
  {
    key: "materiel",
    input: { title: "Préparer le matériel pour l'entraînement", contextId: "tigerstorm", dueOn: addDays(today, 1), importance: 3 },
    link: { to: "entrainement", relation: "prepares" },
  },
  {
    key: "licences",
    input: { title: "Valider les licences 2027", contextId: "tigerstorm", dueOn: addDays(today, -1), categoryId: "administratif" },
    link: { to: "mail-licences", relation: "created_from" },
  },
  {
    key: "assurance",
    input: { title: "Payer l'assurance auto", contextId: "perso", dueOn: today, categoryId: "administratif", importance: 3 },
  },
  { key: "restaurant", input: { title: "Réserver le restaurant pour samedi", status: "inbox" } },
  { key: "garage", input: { title: "Recevoir le devis du garage", contextId: "perso", status: "waiting", waitingFor: "Garage (démo)" } },
  { key: "piano", input: { title: "Apprendre le piano", contextId: "perso", status: "someday" } },
  {
    key: "poubelles",
    input: { title: "Sortir les poubelles", contextId: "perso", dueOn: addDays(today, 2), recurrence: "FREQ=WEEKLY", estimateMinutes: 10 },
  },
];

// ── Lot 2 : boîte mail de démonstration (mails déjà triés) ───────────────
const DEMO_MAILBOX = "demo-mail";
type DemoMail = {
  key: string;
  subject: string;
  from: { name: string; address: string };
  hoursAgo: number;
  body: string;
  bulk?: boolean;
  triage: { type: MailType; urgency: number; summary: string; contextId: string | null; dueInDays?: number; needsReply?: boolean };
  parcel?: Omit<ParcelExtract, "orderedOn" | "deliveredOn"> & { orderedOn?: null; deliveredOn?: null };
  request?: { app: string; priority: "low" | "normal" | "high" | "urgent"; title: string };
};
const mails: DemoMail[] = [
  {
    key: "licences",
    subject: "Licences 2027 à valider",
    from: { name: "Fédération (démo)", address: "secretariat@federation.example.test" },
    hoursAgo: 3,
    body: "Bonjour,\n\nMerci de valider la liste des licences 2027 du club avant la fin de la semaine.\n\nLe secrétariat",
    triage: {
      type: "action",
      urgency: 3,
      summary: "La fédération demande de valider les licences 2027 avant la fin de la semaine.",
      contextId: "tigerstorm",
      dueInDays: 4,
      needsReply: true,
    },
  },
  {
    key: "acces-pret",
    subject: "Accès bloqué à Prêt",
    from: { name: "Yan Exemple", address: "yan@client.example.test" },
    hoursAgo: 5,
    body: "Bonjour,\n\nDepuis ce matin, je n'arrive plus à me connecter à Prêt : le code reçu par SMS est refusé.\n\nYan",
    triage: {
      type: "action",
      urgency: 3,
      summary: "Un utilisateur de Prêt ne peut plus se connecter : le code SMS est refusé.",
      contextId: "pret",
      needsReply: true,
    },
    request: { app: "pret", priority: "high", title: "connexion impossible (code SMS refusé)" },
  },
  {
    key: "facture-salle",
    subject: "Facture location de la salle",
    from: { name: "Centre sportif (démo)", address: "compta@sport.example.test" },
    hoursAgo: 20,
    body: "Facture n° 2026-118 pour la location de la salle : 320 EUR à régler sous 14 jours.",
    triage: {
      type: "facture",
      urgency: 2,
      summary: "Facture de 320 EUR pour la location de la salle, à régler sous 14 jours.",
      contextId: "tigerstorm",
      dueInDays: 14,
    },
  },
  {
    key: "commande",
    subject: "Votre commande 4521 est expédiée",
    from: { name: "Boutique (démo)", address: "commandes@boutique.example.test" },
    hoursAgo: 8,
    body: "Votre commande 4521 (chargeur de batterie) est partie avec bpost. Livraison prévue dans deux jours.",
    triage: { type: "commande", urgency: 1, summary: "La commande 4521 est expédiée, livraison dans deux jours.", contextId: "perso" },
    parcel: {
      merchant: "Boutique (démo)",
      orderNumber: "4521",
      carrier: "bpost",
      trackingNumber: "CD123456789BE",
      trackingUrl: "https://suivi.example.test/CD123456789BE",
      status: "shipped",
      expectedOn: addDays(today, 2),
    },
  },
  {
    key: "train",
    subject: "Vos billets Bruxelles → Paris",
    from: { name: "Rail (démo)", address: "billets@rail.example.test" },
    hoursAgo: 30,
    body: "Vos billets pour vendredi, départ 08:13 de Bruxelles-Midi, voiture 4 (espace fauteuil roulant).",
    triage: { type: "billet", urgency: 1, summary: "Billets de train pour Paris vendredi, départ 08:13.", contextId: "perso" },
  },
  {
    key: "compte-rendu",
    subject: "Compte rendu du comité",
    from: { name: "Camille Exemple", address: "camille@club.example.test" },
    hoursAgo: 26,
    body: "Bonsoir à tous, voici le compte rendu de la réunion du comité. Rien de particulier à faire.",
    triage: {
      type: "info",
      urgency: 1,
      summary: "Compte rendu de la réunion du comité, sans action.",
      contextId: "tigerstorm",
      needsReply: false,
    },
  },
  {
    key: "lettre-club",
    subject: "La lettre de la ligue",
    from: { name: "Ligue (démo)", address: "news@ligue.example.test" },
    hoursAgo: 40,
    bulk: true,
    body: "Au sommaire ce mois-ci : la journée nationale, un portrait d'arbitre et le calendrier de la coupe.",
    triage: {
      type: "newsletter",
      urgency: 1,
      summary: "Lettre mensuelle de la ligue : journée nationale, portrait, calendrier.",
      contextId: "tigerstorm",
    },
  },
  {
    key: "lettre-outil",
    subject: "Les nouveautés de novembre",
    from: { name: "Outil (démo)", address: "news@outil.example.test" },
    hoursAgo: 50,
    bulk: true,
    body: "Découvrez les nouveautés du mois : tableaux de bord, intégrations et mode sombre.",
    triage: {
      type: "newsletter",
      urgency: 1,
      summary: "Nouveautés de l'outil : tableaux de bord, intégrations, mode sombre.",
      contextId: "pret",
    },
  },
];

// ── Lot 2 : application de démonstration dans le méga hub ────────────────
const DEMO_APP: AppContext = {
  connectorId: "demo-app",
  appId: "demo",
  appName: "Application de démo",
  contextId: null,
  actor: "system",
};

async function known(client: pg.PoolClient, externalId: string): Promise<string | undefined> {
  return (await client.query<{ id: string }>(`SELECT id FROM items WHERE source = 'demo' AND external_id = $1`, [externalId])).rows[0]?.id;
}

/** Les fonctions du CRM, de la santé et du coffre ne prennent pas d'identifiant externe : l'élément créé est marqué « démo » dans la même transaction. */
async function markDemo(client: pg.PoolClient, itemId: string, externalId: string) {
  await client.query(`UPDATE items SET source = 'demo', external_id = $2 WHERE id = $1`, [itemId, externalId]);
}

/** Le chiffrement est obligatoire pour la santé et le coffre : sans clé (CI), ces données de démonstration sont sautées. */
function optionalKeyring(): Keyring | null {
  try {
    return encryptionKeyring();
  } catch {
    return null;
  }
}

/** Jour et mois d'une date AAAA-MM-JJ (anniversaire sans année). */
function birthdayOn(date: string) {
  const [, month, day] = date.split("-").map(Number);
  return { month: month!, day: day! };
}

try {
  const ids = new Map<string, string>();
  let created = 0;
  for (const item of items) {
    const { item: saved, outcome } = await upsertExternalItem(pool, { ...item, source: "demo", externalId: `demo-${item.key}` }, "system");
    ids.set(item.key, saved.id);
    if (outcome === "created") created++;
  }

  await withTransaction(pool, async (client) => {
    await client.query(
      `INSERT INTO connectors (id, kind, label, enabled) VALUES ($1, 'demo-calendar', 'Agenda de démonstration', false) ON CONFLICT (id) DO NOTHING`,
      [DEMO_CONNECTOR],
    );
    await syncCalendarList(
      client,
      DEMO_CONNECTOR,
      calendars.map((c) => ({ url: c.url, displayName: c.displayName, color: null, ctag: null })),
      { writable: true, actor: "system" },
    );
    const rows = await client.query<{ id: string; remote_url: string }>(`SELECT id, remote_url FROM calendars WHERE connector_id = $1`, [
      DEMO_CONNECTOR,
    ]);
    for (const calendar of calendars) {
      const id = rows.rows.find((r) => r.remote_url === calendar.url)!.id;
      await client.query(`UPDATE calendars SET context_id = $2 WHERE id = $1 AND context_id IS NULL`, [id, calendar.contextId]);
    }
    for (const event of events) {
      const calendar = calendars[event.calendar]!;
      const calendarId = rows.rows.find((r) => r.remote_url === calendar.url)!.id;
      const day = addDays(today, event.day);
      const fields = event.allDay
        ? { start: zonedTimeToInstant(day), end: zonedTimeToInstant(addDays(day, 1)), allDay: true }
        : { start: zonedTimeToInstant(day, event.start), end: zonedTimeToInstant(day, event.end), allDay: false };
      const href = `${calendar.url}${event.key}.ics`;
      const existing = (await client.query<{ item_id: string }>(`SELECT item_id FROM calendar_events WHERE href = $1`, [href])).rows[0];
      if (existing) {
        ids.set(event.key, existing.item_id);
        continue;
      }
      const ics = buildEventObject(`demo-${event.key}@example.test`, {
        summary: event.title,
        description: null,
        location: event.location ?? null,
        ...fields,
      });
      await applyRemoteObject(
        client,
        { id: calendarId, connectorId: DEMO_CONNECTOR, contextId: calendar.contextId },
        { href, etag: '"demo"', ics },
        "system",
      );
      ids.set(
        event.key,
        (await client.query<{ item_id: string }>(`SELECT item_id FROM calendar_events WHERE href = $1`, [href])).rows[0]!.item_id,
      );
      created++;
    }

    // Anciennes versions de la démo : un « mail » et une « demande » sans boîte derrière (lot 0).
    await client.query(
      `UPDATE items SET archived_at = now() WHERE source = 'demo' AND external_id IN ('demo-mail-licences', 'demo-pret') AND archived_at IS NULL`,
    );

    // Lot 2 : la boîte de démonstration et ses mails, déjà triés (le worker n'a rien à faire).
    await client.query(
      `INSERT INTO connectors (id, kind, label, context_id, enabled, config)
       VALUES ($1, 'gmail', 'Boîte de démonstration', 'tigerstorm', false, $2) ON CONFLICT (id) DO NOTHING`,
      [
        DEMO_MAILBOX,
        JSON.stringify({
          provider: "google",
          address: "demo@example.test",
          archiveSinceMonths: 24,
          triage: true,
          triageFrom: new Date().toISOString(),
        }),
      ],
    );
    for (const mail of mails) {
      const providerId = `demo-${mail.key}`;
      const receivedAt = new Date(Date.now() - mail.hoursAgo * 3_600_000);
      const message: NormalizedMessage = {
        providerId,
        threadId: providerId,
        messageIdHeader: `<${providerId}@example.test>`,
        inReplyTo: null,
        references: null,
        folder: "inbox",
        labels: ["INBOX"],
        from: mail.from,
        to: [{ name: "Alex", address: "demo@example.test" }],
        cc: [],
        replyTo: [],
        subject: mail.subject,
        snippet: mail.body.slice(0, 140),
        bodyText: mail.body,
        bodyHtml: null,
        sentAt: receivedAt,
        receivedAt,
        isRead: mail.hoursAgo > 24,
        isStarred: false,
        attachments: [],
        listUnsubscribe: mail.bulk ? "<https://news.example.test/desinscription>" : null,
        listId: null,
        isBulk: Boolean(mail.bulk),
        sizeBytes: 2048,
      };
      const outcome = await applyRemoteMessage(
        client,
        { connectorId: DEMO_MAILBOX, contextId: "tigerstorm", actor: "system", triageEnabled: false, triageFrom: new Date() },
        message,
      );
      const itemId = (
        await client.query<{ item_id: string }>(`SELECT item_id FROM mail_messages WHERE connector_id = $1 AND provider_id = $2`, [
          DEMO_MAILBOX,
          providerId,
        ])
      ).rows[0]!.item_id;
      ids.set(`mail-${mail.key}`, itemId);
      if (outcome !== "created") continue;
      created++;
      const t = mail.triage;
      await client.query(
        `UPDATE mail_triage SET status = 'done', type = $2, urgency = $3, summary = $4, due_on = $5, needs_reply = $6, extracted = $7,
           method = 'ai', model = 'démo', prompt_version = 'démo', skip_reason = NULL, triaged_at = now()
         WHERE item_id = $1`,
        [
          itemId,
          t.type,
          t.urgency,
          t.summary,
          t.dueInDays === undefined ? null : addDays(today, t.dueInDays),
          t.needsReply ?? false,
          JSON.stringify({ parcel: mail.parcel ?? null, appRequest: mail.request ? { app: mail.request.app } : null }),
        ],
      );
      await client.query(`UPDATE items SET summary = $2, context_id = $3 WHERE id = $1`, [itemId, t.summary, t.contextId]);
      if (mail.parcel) {
        await upsertParcelFromMail(
          client,
          { ...mail.parcel, orderedOn: null, deliveredOn: null },
          { itemId, contextId: t.contextId, receivedOn: localDate(receivedAt) },
          "system",
        );
      }
      if (mail.request) {
        await recordMailRequest(
          client,
          {
            mailItemId: itemId,
            app: mail.request.app,
            priority: mail.request.priority,
            title: mail.request.title,
            summary: t.summary,
            requesterName: mail.from.name,
            requesterEmail: mail.from.address,
            receivedAt,
          },
          "system",
        );
      }
    }

    // Lot 2 : une application branchée au méga hub (connecteur coupé : rien n'est appelé).
    await client.query(
      `INSERT INTO connectors (id, kind, label, enabled, config, status, last_success_at)
       VALUES ($1, 'sylas-contract', $2, false, $3, 'ok', now()) ON CONFLICT (id) DO NOTHING`,
      [
        DEMO_APP.connectorId,
        DEMO_APP.appName,
        JSON.stringify({
          baseUrl: "https://app.example.test",
          appId: DEMO_APP.appId,
          appUrl: "https://app.example.test",
          capabilities: ["tasks", "metrics"],
        }),
      ],
    );
    const stamp = new Date().toISOString();
    for (const task of [
      { id: "demo-t1", title: "Valider la nouvelle grille tarifaire", priority: "urgent" as const, dueOn: today },
      { id: "demo-t2", title: "Relire les conditions générales", priority: "high" as const, dueOn: addDays(today, 3) },
      { id: "demo-t3", title: "Préparer la démo client", priority: "normal" as const, dueOn: null },
    ]) {
      const outcome = await upsertHubTask(client, DEMO_APP, {
        ...task,
        status: "open",
        url: `https://app.example.test/taches/${task.id}`,
        assignee: null,
        group: null,
        updatedAt: stamp,
      });
      if (outcome === "created") created++;
    }
    await replaceMetrics(client, DEMO_APP.connectorId, [
      { key: "utilisateurs-actifs", label: "Utilisateurs actifs", value: 128, unit: null, period: "30 jours", trend: "up" },
      { key: "demandes-ouvertes", label: "Demandes ouvertes", value: 4, unit: null, period: null, trend: "flat" },
    ]);

    let projectId = await known(client, "demo-projet-subsides");
    if (!projectId) {
      projectId = (
        await createProject(
          client,
          { title: "Subsides 2027", contextId: "tigerstorm", source: "demo", externalId: "demo-projet-subsides" },
          "system",
        )
      ).id;
      created++;
    }
    const projectTasks: TaskInput[] = [
      { title: "Rassembler les pièces justificatives", heading: "Dossier", importance: 3, dueOn: addDays(today, 4) },
      { title: "Budget prévisionnel", heading: "Dossier", dueOn: addDays(today, 6) },
      { title: "Remercier la commune", heading: "Après", status: "someday" },
    ];
    for (const [index, input] of projectTasks.entries()) {
      const externalId = `demo-projet-tache-${index}`;
      if (await known(client, externalId)) continue;
      await createTask(client, { ...input, projectId, source: "demo", externalId }, "system");
      created++;
    }
    for (const task of tasks) {
      const externalId = `demo-tache-${task.key}`;
      let id = await known(client, externalId);
      if (!id) {
        id = (await createTask(client, { ...task.input, source: "demo", externalId }, "system")).id;
        created++;
      }
      ids.set(task.key, id);
      if (task.link) await linkItems(client, { fromItemId: id, toItemId: ids.get(task.link.to)!, relation: task.link.relation }, "system");
    }
  });

  // Lot 2 : textes de SYLAS du jour (déjà là : rien n'est remplacé).
  await saveBriefing(
    pool,
    {
      kind: "morning",
      periodStart: today,
      periodEnd: today,
      content:
        "Bonjour Alex. Journée plutôt calme : l'entraînement à 10 h, puis le point partenaires de Volte à 14 h.\n\nÀ ne pas oublier : les licences 2027 à valider pour la fédération, et la facture de la salle. Un colis arrive dans deux jours.",
      facts: { demo: true },
    },
    { actor: "system" },
  );
  await saveBriefing(
    pool,
    {
      kind: "newsletter_digest",
      periodStart: addDays(today, -6),
      periodEnd: today,
      content:
        "2 newsletters cette semaine.\n\n- La lettre de la ligue : journée nationale, portrait d'un arbitre, calendrier de la coupe.\n- Outil (démo) : nouveaux tableaux de bord et mode sombre.",
      facts: { demo: true, newsletters: 2 },
    },
    { actor: "system" },
  );

  // Lot 2 : une conversation avec l'assistant et sa proposition, à valider.
  const conversationTitle = "Démo : préparer samedi";
  const conversation = (await pool.query<{ id: string }>(`SELECT id FROM assistant_conversations WHERE title = $1`, [conversationTitle]))
    .rows[0];
  if (!conversation) {
    const id = (
      await pool.query<{ id: string }>(`INSERT INTO assistant_conversations (title) VALUES ($1) RETURNING id`, [conversationTitle])
    ).rows[0]!.id;
    const question = "Qu'est-ce que je dois préparer pour le match de samedi ?";
    const answer =
      "Pour samedi : le matériel de l'entraînement est déjà prévu demain. Je te propose d'ajouter une tâche pour confirmer les chauffeurs : valide-la ci-dessous si elle te convient.";
    await pool.query(
      `INSERT INTO assistant_messages (conversation_id, role, api_content, display_text, tools_used)
       VALUES ($1, 'user', $2, $3, '{}'), ($1, 'assistant', $4, $5, '{lister_taches,proposer_tache}')`,
      [id, JSON.stringify([{ type: "text", text: question }]), question, JSON.stringify([{ type: "text", text: answer }]), answer],
    );
    await createProposal(
      pool,
      {
        kind: "create_task",
        payload: { title: "Confirmer les chauffeurs pour samedi", dueOn: addDays(today, 2), contextId: "tigerstorm", importance: 3 },
        source: "assistant",
        conversationId: id,
      },
      "ai",
    );
    created++;
  }

  // Lot 2 : les règles du centre d'automatisations (installées d'habitude par le worker).
  await syncBuiltinRules(pool);

  // Lot 3 : l'organisation de démonstration devient une fiche du CRM, puis deux personnes (jamais dans iCloud).
  await pool.query(
    `INSERT INTO crm_organizations (item_id, match_name, email_domain) VALUES ($1, $2, 'federation.example.test') ON CONFLICT DO NOTHING`,
    [ids.get("federation")!, matchName("Fédération (démo)")],
  );
  const people = [
    {
      key: "marie",
      input: {
        givenName: "Marie",
        familyName: "Démo",
        organization: "Fédération (démo)",
        jobTitle: "Secrétaire",
        emails: [{ label: "travail", value: "marie@federation.example.test" }],
        birthday: birthdayOn(addDays(today, 3)),
        keepInTouchDays: 30,
        tags: ["licences"],
        contextId: "tigerstorm",
      },
      note: { kind: "call" as const, daysAgo: 12, note: "Licences 2027 : la liste est à valider avant vendredi." },
    },
    {
      key: "paul",
      input: {
        givenName: "Paul",
        familyName: "Exemple",
        emails: [{ label: "perso", value: "paul@example.test" }],
        birthday: birthdayOn(today),
        important: true,
        keepInTouchDays: 60,
        giftIdeas: "Un livre sur la course à pied.",
        contextId: "perso",
      },
      note: { kind: "meeting" as const, daysAgo: 75, note: "Café : il prépare le semi-marathon de Bruxelles." },
    },
  ];
  for (const person of people) {
    await withTransaction(pool, async (client) => {
      const externalId = `demo-personne-${person.key}`;
      if (await known(client, externalId)) return;
      const { id } = await createPerson(client, { ...person.input, inICloud: false }, "system");
      await markDemo(client, id, externalId);
      const occurredAt = zonedTimeToInstant(addDays(today, -person.note.daysAgo), "18:00");
      await addInteractionNote(client, id, { kind: person.note.kind, occurredAt, note: person.note.note }, "system");
      created++;
    });
  }
  for (const label of ["Pain", "Bananes"]) {
    const open = await pool.query(`SELECT 1 FROM shopping_list_items WHERE label = $1 AND done_at IS NULL`, [label]);
    if (!open.rowCount) await addShoppingItem(pool, { label }, "system");
  }

  // Lot 3 : santé et coffre, chiffrés (sautés sans clé de chiffrement).
  const keyring = optionalKeyring();
  if (keyring) {
    const treatments = [
      {
        key: "vitamine",
        input: { kind: "supplement" as const, name: "Vitamine D (démo)", times: ["08:00"], stock: 6, lowStockThreshold: 10 },
      },
      {
        key: "traitement",
        input: { kind: "medication" as const, name: "Traitement (démo)", times: ["08:00", "20:00"], stock: 40, lowStockThreshold: 10 },
      },
    ];
    for (const treatment of treatments) {
      await withTransaction(pool, async (client) => {
        const externalId = `demo-sante-${treatment.key}`;
        if (await known(client, externalId)) return;
        const { id } = await createTreatment(client, keyring, treatment.input, "system", today);
        await markDemo(client, id, externalId);
        created++;
      });
    }
    await withTransaction(pool, async (client) => {
      if (await known(client, "demo-coffre-identite")) return;
      const id = await storeInVault(
        client,
        keyring,
        { title: "Carte d'identité (démo)", category: "identite", expiresOn: addDays(today, 20), remindDays: 30, contextId: "perso" },
        { name: "carte-identite-demo.pdf", bytes: Buffer.from("%PDF-1.7\n% document de démonstration\n%%EOF\n") },
        "system",
      );
      await markDemo(client, id, "demo-coffre-identite");
      created++;
    });
  } else {
    console.log("Démo : santé et coffre sautés (SYLAS_ENCRYPTION_KEYS absente).");
  }

  // Lot 4 : un budget de démonstration, lu par pullBudget comme un vrai (le connecteur reste coupé).
  created += await seedDemoBudget();

  // Lot 5 : sport (séances par le vrai code de réception d'Apple Santé) et journal ; mesures et textes chiffrés, sautés sans clé.
  created += await seedDemoSport(keyring);

  // Lot 6 : voyages, billets, bucket list, objectifs, trophées, récap (sans Immich : pas de photos).
  created += await seedDemoMemory();

  // Lot 7 : notes, citations, Homestead et terrains.
  created += await seedDemoKnowledge();

  // Lot 8 : livres, objets, envies et prêts.
  created += await seedDemoInventory();

  // Lot 9 : maison (copie d'appareils, Home Assistant coupé) et lectures Streameo.
  created += await seedDemoHome();

  // Lot 10 : le plan 3D du Homestead (après la maison : les pièces se relient à ses zones).
  created += await seedDemoPlan();
  // Lot 11 : les trouvailles (après le plan : la piscine a son espace).
  created += await seedDemoFinds();
  // Lot 12 : « Chez moi », les meubles et les livres rangés (après les livres du lot 8 et le plan du lot 10).
  created += await seedDemoLibrary();
  // Lot 12B : antiquités et objets rangés, meubles qui sont des objets, déménagement (après la bibliothèque).
  created += await seedDemoObjectsInFurniture();
  // Graphe des notes (ADR 0041) : une douzaine de notes reliées entre elles et à des éléments.
  created += await seedDemoNoteGraph();
  // Lot 14B : fenêtres des projets (défraiements, sponsors, subsides, versements).
  created += await seedDemoProjects();

  let linked = 0;
  for (const link of [
    { from: "mail-licences", to: "federation", relation: "involves" as const },
    { from: "licences", to: "federation", relation: "involves" as const },
  ]) {
    const result = await linkItems(
      pool,
      { fromItemId: ids.get(link.from)!, toItemId: ids.get(link.to)!, relation: link.relation },
      "system",
    );
    if (result.created) linked++;
  }
  console.log(`Démo : ${created} élément(s) créé(s), ${linked} lien(s) ajouté(s) (déjà présents ignorés).`);
} finally {
  await pool.end();
}

/**
 * Budget de démonstration (lot 4) : un budget Actual en mémoire, passé au
 * vrai code de lecture (pullBudget). Puis l'état du classement par Claude,
 * posé directement : une proposition en attente, un classement fait seul.
 */
async function seedDemoBudget(): Promise<number> {
  const connectorId = "actual-demo";
  const exists = await pool.query(`SELECT 1 FROM connectors WHERE id = $1`, [connectorId]);
  await pool.query(
    `INSERT INTO connectors (id, kind, label, context_id, enabled, config, status, last_sync_at, last_success_at)
     VALUES ($1, 'actual-budget', 'Actual · Perso (démo)', 'perso', false, $2, 'ok', now(), now()) ON CONFLICT (id) DO NOTHING`,
    [
      connectorId,
      JSON.stringify({ serverUrl: "http://actual.example.test:5006", publicUrl: null, syncId: "demo-perso", budgetName: "Perso (démo)" }),
    ],
  );
  await pool.query(
    `INSERT INTO finance_budgets (connector_id, server_version, bank_sync_requested_at) VALUES ($1, '26.12.0', now() - interval '3 hours')
     ON CONFLICT (connector_id) DO NOTHING`,
    [connectorId],
  );
  if (exists.rowCount) return 0;

  const day = (offset: number) => addDays(today, offset);
  const month = `${today.slice(0, 7)}`;
  const tx = (id: string, date: string, amount: number, payee: string, extra: Partial<ActualTransaction> = {}): ActualTransaction => ({
    id: `demo-${id}`,
    accountId: "demo-courant",
    parentId: null,
    date,
    amount,
    payee,
    importedPayee: payee.toUpperCase(),
    notes: null,
    categoryId: null,
    transfer: false,
    startingBalance: false,
    cleared: true,
    reconciled: false,
    ...extra,
  });
  const transactions: ActualTransaction[] = [
    tx("ouverture", day(-200), 320_000, "Solde d'ouverture", { startingBalance: true }),
    ...[180, 150, 120, 90, 60, 30].map((d, i) => tx(`salaire-${i}`, day(-d), 260_000, "Employeur (démo)", { categoryId: "demo-salaire" })),
    ...[175, 145, 115, 85, 55, 25].map((d, i) =>
      tx(`musique-${i}`, day(-d), -1099, "Musique en ligne (démo)", { categoryId: "demo-loisirs" }),
    ),
    ...[170, 140, 110, 80, 50, 20].map((d, i) => tx(`loyer-${i}`, day(-d), -95_000, "Loyer (démo)", { categoryId: "demo-logement" })),
    ...[40, 26, 12].map((d, i) => tx(`courses-${i}`, day(-d), -6400 - i * 730, "Supermarché (démo)", { categoryId: "demo-courses" })),
    tx("courses-auto", day(-3), -4250, "Supermarché (démo)"),
    tx("meuble", day(-5), -62_000, "Magasin de meubles (démo)"),
    tx("virement", day(-6), -15_000, "M. Exemple"),
    tx("pharmacie", day(-2), -1990, "Pharmacie (démo)"),
    tx("epargne", day(-10), -50_000, "Épargne (démo)", { transfer: true }),
    tx("epargne-2", day(-10), 50_000, "Compte courant (démo)", { accountId: "demo-epargne", transfer: true }),
  ];
  const session: ActualBudgetSession = {
    serverVersion: async () => "26.12.0",
    bankSync: async () => ({ newTransactions: 0, errors: [] }),
    accounts: async () => [
      {
        id: "demo-courant",
        name: "Compte courant (démo)",
        offBudget: false,
        closed: false,
        balance: 418_230,
        bankSyncSource: "enablebanking",
        bankSyncStatus: "ok",
        lastBankSyncAt: new Date(Date.now() - 3 * 3_600_000),
      },
      {
        id: "demo-epargne",
        name: "Épargne (démo)",
        offBudget: true,
        closed: false,
        balance: 1_250_000,
        bankSyncSource: null,
        bankSyncStatus: null,
        lastBankSyncAt: null,
      },
    ],
    categories: async () => [
      { id: "demo-courses", name: "Courses", groupName: "Quotidien", isIncome: false, hidden: false },
      { id: "demo-logement", name: "Logement", groupName: "Fixe", isIncome: false, hidden: false },
      { id: "demo-loisirs", name: "Loisirs", groupName: "Plaisirs", isIncome: false, hidden: false },
      { id: "demo-maison", name: "Meubles", groupName: "Maison", isIncome: false, hidden: false },
      { id: "demo-sante", name: "Santé", groupName: "Quotidien", isIncome: false, hidden: false },
      { id: "demo-salaire", name: "Salaire", groupName: "Revenus", isIncome: true, hidden: false },
    ],
    transactions: async (accountId) => transactions.filter((t) => t.accountId === accountId),
    currentCategory: async (id) => transactions.find((t) => t.id === id)?.categoryId,
    setCategory: async () => undefined,
    budgetMonth: async (m) =>
      m === month
        ? [
            { categoryId: "demo-courses", budgeted: 30_000, spent: -34_200, balance: -4200 },
            { categoryId: "demo-logement", budgeted: 95_000, spent: -95_000, balance: 0 },
            { categoryId: "demo-loisirs", budgeted: 5000, spent: -1099, balance: 3901 },
          ]
        : [],
    sync: async () => undefined,
  };
  const client = await pool.connect();
  let created = 0;
  try {
    await client.query("BEGIN");
    created = (await pullBudget(client, session, { connectorId, contextId: "perso", actor: "system" })).created;
    // Notée par Alex il y a 80 jours : l'accès bancaire finit dans 10 jours.
    await client.query(`UPDATE finance_accounts SET consent_given_on = $2 WHERE connector_id = $1 AND remote_id = 'demo-courant'`, [
      connectorId,
      day(-80),
    ]);
    await client.query(`UPDATE connectors SET consent_expires_at = $2::date WHERE id = $1`, [connectorId, day(10)]);
    // Une proposition de Claude en attente, et un classement fait seul (déjà écrit dans Actual).
    await client.query(
      `UPDATE finance_transactions SET suggestion_status = 'proposed', suggested_category_remote_id = 'demo-maison',
              suggestion_confidence = 0.95, suggested_at = now()
        WHERE connector_id = $1 AND remote_id = 'demo-meuble'`,
      [connectorId],
    );
    await client.query(
      `UPDATE finance_transactions SET category_remote_id = 'demo-courses', category_source = 'claude', suggestion_status = 'applied',
              suggested_category_remote_id = 'demo-courses', suggestion_confidence = 0.97, suggested_at = now()
        WHERE connector_id = $1 AND remote_id = 'demo-courses-auto'`,
      [connectorId],
    );
    await client.query(
      `UPDATE finance_transactions SET suggestion_status = 'failed', suggestion_confidence = 0.2, suggested_at = now()
        WHERE connector_id = $1 AND remote_id = 'demo-virement'`,
      [connectorId],
    );
    await client.query(`UPDATE items SET source = 'demo' WHERE source = 'actual' AND external_id LIKE $1`, [`${connectorId}:%`]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return created;
}

/** Date au format de Health Auto Export (« yyyy-MM-dd HH:mm:ss Z »), en UTC. */
function hae(day: string, time: string, minutesLater = 0): string {
  const date = new Date(new Date(`${day}T${time}:00Z`).getTime() + minutesLater * 60_000);
  return `${date.toISOString().slice(0, 19).replace("T", " ")} +0000`;
}

/**
 * Sport et journal de démonstration (lot 5). Les séances passent par le vrai
 * code de réception d'Apple Santé (la rotation est choisie par lui) ; leurs
 * identifiants « DEMO-… » les rendent rejouables sans doublon. Ce qu'Alex
 * crée lui-même (rotation, matériel, habitudes) n'est ajouté que s'il n'y en
 * a pas encore : les données des tests de bout en bout restent telles quelles.
 */
async function seedDemoSport(keyring: Keyring | null): Promise<number> {
  const day = (offset: number) => addDays(today, offset);
  let created = 0;

  if ((await listRoutines(pool)).length === 0) {
    await createRoutine(
      pool,
      {
        name: "A — Poussée (démo)",
        content: "Développé couché 4×8\nDéveloppé militaire 3×10\nDips 3×12",
        lightContent: "Développé couché 3×8 sans aller à l'échec, puis 15 min de mobilité.",
      },
      "system",
    );
    await createRoutine(pool, { name: "B — Tirage (démo)", content: "Tractions 5×5\nRowing barre 4×8\nFace pull 3×15" }, "system");
    await createRoutine(pool, { name: "C — Jambes (démo)", content: "Squat 5×5\nSoulevé de terre roumain 3×8\nFentes 3×12" }, "system");
    await updateSportSettings(pool, { trainingWeekdays: [1, 3, 5], readinessEnabled: true }, "system");
  }
  if ((await listSkills(pool)).length === 0) {
    const skill = await createSkill(
      pool,
      { name: "Front lever (démo)", steps: ["Tuck", "Advanced tuck", "Straddle", "Full"], notes: "Tenir 10 s avant de passer à la suite." },
      "system",
    );
    await setSkillStep(pool, skill, { step: 1 }, "system");
  }
  // Le matériel avant les séances : le vélo et les chaussures par défaut reçoivent les sorties et les courses.
  const equipment = await listEquipment(pool);
  if (!equipment.some((e) => e.kind === "bike")) {
    const bike = await saveEquipment(
      pool,
      null,
      { kind: "bike", name: "Vélo de route (démo)", initialKm: 2400, isDefault: true },
      "system",
    );
    // Changée il y a 2 300 km : bientôt à refaire.
    await addMaintenance(pool, { equipmentId: bike, label: "Chaîne", intervalKm: 2500, lastDoneOn: day(-200), lastDoneKm: 200 }, "system");
  }
  if (!equipment.some((e) => e.kind === "shoes")) {
    await saveEquipment(pool, null, { kind: "shoes", name: "Chaussures de course (démo)", initialKm: 310, isDefault: true }, "system");
  }

  const gym = (id: string, offset: number, minutes: number) => ({
    id,
    name: "Traditional Strength Training",
    start: hae(day(offset), "17:30"),
    end: hae(day(offset), "17:30", minutes),
    duration: minutes * 60,
    activeEnergyBurned: { qty: minutes * 6, units: "kcal" },
    heartRate: { avg: { qty: 118, units: "count/min" }, max: { qty: 151, units: "count/min" } },
    location: "Indoor",
  });
  const run = (id: string, offset: number, km: number, minutes: number) => ({
    id,
    name: "Outdoor Run",
    start: hae(day(offset), "06:30"),
    end: hae(day(offset), "06:30", minutes),
    duration: minutes * 60,
    distance: { qty: km, units: "km" },
    activeEnergyBurned: { qty: Math.round(km * 62), units: "kcal" },
    heartRate: { avg: { qty: 151, units: "count/min" }, max: { qty: 174, units: "count/min" } },
    elevationUp: { qty: Math.round(km * 9), units: "m" },
    location: "Outdoor",
  });
  const ride = (id: string, offset: number, km: number, minutes: number) => ({
    id,
    name: "Outdoor Cycle",
    start: hae(day(offset), "09:00"),
    end: hae(day(offset), "09:00", minutes),
    duration: minutes * 60,
    distance: { qty: km, units: "km" },
    elevationUp: { qty: Math.round(km * 11), units: "m" },
    location: "Outdoor",
  });
  const workouts = [
    gym("DEMO-GYM-1", -20, 62),
    run("DEMO-RUN-1", -19, 8.2, 44),
    gym("DEMO-GYM-2", -18, 58),
    ride("DEMO-RIDE-1", -16, 42.5, 95),
    gym("DEMO-GYM-3", -15, 65),
    run("DEMO-RUN-2", -14, 10.4, 55),
    gym("DEMO-GYM-4", -13, 60),
    {
      id: "DEMO-SWIM-1",
      name: "Pool Swim",
      start: hae(day(-12), "12:15"),
      end: hae(day(-12), "12:15", 40),
      duration: 2400,
      distance: { qty: 1500, units: "m" },
      location: "Indoor",
    },
    gym("DEMO-GYM-5", -11, 57),
    run("DEMO-RUN-3", -9, 6.1, 33),
    gym("DEMO-GYM-6", -8, 61),
    ride("DEMO-RIDE-2", -7, 61, 140),
    gym("DEMO-GYM-7", -6, 59),
    run("DEMO-RUN-4", -5, 12, 66),
    gym("DEMO-GYM-8", -4, 63),
    run("DEMO-RUN-5", -2, 7.5, 40),
    gym("DEMO-GYM-9", -1, 60),
  ];

  // Mesures d'Apple Santé (avec la clé) : deux semaines normales, puis une nuit courte ce matin.
  const nights = Array.from({ length: 14 }, (_, i) => day(-13 + i));
  const metrics = keyring
    ? [
        {
          name: "sleep_analysis",
          units: "hr",
          data: nights.map((d, i) => {
            const hours = d === today ? 5.6 : 7 + ((i * 37) % 9) / 10;
            return {
              date: hae(d, "00:00"),
              totalSleep: hours,
              deep: Math.round(hours * 13) / 100,
              rem: Math.round(hours * 22) / 100,
              core: Math.round(hours * 60) / 100,
              awake: 0.3,
              inBed: hours + 0.5,
              sleepStart: hae(d, "05:30", -hours * 60),
              sleepEnd: hae(d, "05:30"),
            };
          }),
        },
        { name: "heart_rate_variability", units: "ms", data: nights.map((d, i) => ({ date: hae(d, "06:00"), qty: 56 + ((i * 7) % 10) })) },
        { name: "resting_heart_rate", units: "count/min", data: nights.map((d, i) => ({ date: hae(d, "06:00"), qty: 51 + (i % 3) })) },
        {
          name: "weight_body_mass",
          units: "kg",
          data: nights.filter((_, i) => i % 3 === 0).map((d, i) => ({ date: hae(d, "06:30"), qty: 79.1 - i * 0.2 })),
        },
        {
          name: "step_count",
          units: "count",
          data: nights.filter((d) => d !== today).map((d, i) => ({ date: hae(d, "20:00"), qty: 7000 + ((i * 1733) % 6000) })),
        },
        { name: "mindful_minutes", units: "min", data: [-12, -10, -8, -5, -3, -1].map((o) => ({ date: hae(day(o), "07:00"), qty: 10 })) },
      ]
    : [];
  const body = { data: { workouts, metrics } };
  const before = (await listWorkouts(pool, { from: day(-30), to: today })).length;
  if (keyring) {
    await ingestHealthExport(pool, keyring, body, { automation: "Démo", actor: "system" });
    await computeAndStoreReadiness(pool, keyring, today);
  } else {
    await upsertHealthWorkouts(pool, parseHealthExport(body).workouts, "system");
    console.log("Démo : mesures d'Apple Santé et journal sautés (SYLAS_ENCRYPTION_KEYS absente).");
  }
  const recorded = await listWorkouts(pool, { from: day(-30), to: today, status: "done" });
  created += recorded.length - before;

  // Objectifs, records et médailles : ce que l'automatisation « séance enregistrée » aurait fait, sans notification.
  const goals = await listGoals(pool, today);
  if (!goals.some((g) => g.title === "60 km de course en un mois (démo)")) {
    await createGoal(
      pool,
      {
        kind: "volume",
        title: "60 km de course en un mois (démo)",
        sport: "running",
        metric: "distance",
        target: 60,
        startsOn: day(-20),
        endsOn: day(10),
      },
      "system",
    );
    await createGoal(
      pool,
      { kind: "race", title: "10 km de Liège (démo)", sport: "running", raceOn: day(24), distanceKm: 10, targetMinutes: 50 },
      "system",
    );
  }
  const longest = recorded.filter((w) => w.sport === "running").sort((a, b) => (b.distanceM ?? 0) - (a.distanceM ?? 0))[0];
  if (longest) await noteRecords(pool, longest.id, "system");
  await awardMedals(pool, "system", recorded[0]?.id ?? null);
  await evaluateGoals(pool, "system", today);

  // Habitudes : seulement s'il n'y en a aucune.
  if ((await listHabits(pool)).length === 0) {
    const read = await createHabit(pool, { name: "Lire 10 pages (démo)", frequency: "daily" }, "system");
    await createHabit(
      pool,
      { name: "Bouger 30 minutes (démo)", frequency: "daily", autoRule: { kind: "workout", sport: null, minMinutes: 30 } },
      "system",
    );
    const meditate = await createHabit(
      pool,
      { name: "Méditer (démo)", frequency: "weekly", timesPerWeek: 3, autoRule: { kind: "mindful", minMinutes: 10 } },
      "system",
    );
    for (let offset = -13; offset <= -1; offset++) {
      if (offset !== -9 && offset !== -4) await checkHabit(pool, read, { day: day(offset), done: true }, "system");
    }
    for (const offset of [-12, -10, -8, -5, -3, -1]) await checkHabit(pool, meditate, { day: day(offset), done: true }, "system");
    // « Bouger » se coche seule : la règle, appliquée jour par jour sur les séances reçues.
    for (let offset = -13; offset <= 0; offset++) {
      const d = day(offset);
      const sessions = recorded.filter((w) => localDate(w.startedAt) === d);
      const facts = {
        workouts: sessions.map((w) => ({ sport: w.sport, minutes: Math.round((w.durationSeconds ?? 0) / 60) })),
        sleepHours: null,
        steps: null,
        mindfulMinutes: null,
      };
      await autoCheckHabits(pool, d, facts, "system");
    }
    created += 3;
  }

  // Journal des six derniers jours (chiffré) : humeur, quelques mots, la journée photographiée.
  if (keyring) {
    const entries: [number, number, string | null][] = [
      [-6, 3, null],
      [-5, 4, "Course de 12 km, la plus longue du mois. Jambes lourdes sur la fin."],
      [-4, 2, "Journée chargée, pas lu. Coucher tard."],
      [-3, 4, null],
      [-2, 5, "Bonne sortie le matin, appel avec le club l'après-midi."],
      [-1, 4, "Séance de tirage, dix pages lues avant de dormir."],
    ];
    for (const [offset, mood, text] of entries) {
      if (await isWritten(pool, day(offset))) continue;
      await saveEntry(pool, keyring, day(offset), { mood, text }, "system");
      created++;
    }
  }
  return created;
}

/**
 * Voyages et Hall of Fame de démonstration (lot 6). Tout passe par les
 * fonctions des modules (billets rattachés seuls au voyage de leurs dates,
 * trophées gagnés par la vraie règle « Trophées automatiques ») ; le voyage
 * passé, marqué « démo », rend l'ensemble rejouable sans doublon.
 */
async function seedDemoMemory(): Promise<number> {
  const day = (offset: number) => addDays(today, offset);
  const year = Number(today.slice(0, 4));
  const mark = (itemId: string, externalId: string) =>
    pool.query(`UPDATE items SET source = 'demo', external_id = $2 WHERE id = $1`, [itemId, externalId]);
  if ((await pool.query(`SELECT 1 FROM items WHERE source = 'demo' AND external_id = 'demo-voyage-lisbonne'`)).rowCount) return 0;
  let created = 0;

  // Un voyage passé, dans l'année si possible (récap) : étapes, billets, carnet.
  const start = day(-150).slice(0, 4) === String(year) ? day(-150) : day(-20);
  const lisbon = await createTrip(
    pool,
    { title: "Lisbonne (démo)", destination: "Lisbonne et Sintra", startsOn: start, endsOn: addDays(start, 5), budget: 900 },
    "system",
    today,
  );
  await mark(lisbon, "demo-voyage-lisbonne");
  await addStop(
    pool,
    lisbon,
    {
      place: { name: "Lisbonne (démo)", city: "Lisbonne", countryCode: "PT", latitude: 38.7223, longitude: -9.1393 },
      arriveOn: start,
      leaveOn: addDays(start, 3),
      notes: "Alfama, tram 28, pastéis de nata.",
    },
    "system",
    today,
  );
  await addStop(
    pool,
    lisbon,
    {
      place: { name: "Sintra (démo)", city: "Sintra", countryCode: "PT", latitude: 38.8029, longitude: -9.3817 },
      arriveOn: addDays(start, 3),
      leaveOn: addDays(start, 5),
    },
    "system",
    today,
  );
  await createTicket(
    pool,
    {
      title: "Vol Bruxelles → Lisbonne (démo)",
      category: "flight",
      venue: "Bruxelles-National",
      city: "Lisbonne",
      countryCode: "PT",
      startsOn: start,
      startsTime: "07:15",
      price: 129,
    },
    "system",
  );
  await createTicket(
    pool,
    {
      title: "Concert de fado (démo)",
      category: "concert",
      venue: "Coliseu (démo)",
      city: "Lisbonne",
      countryCode: "PT",
      startsOn: addDays(start, 2),
      startsTime: "21:30",
      price: 35,
    },
    "system",
  );
  await saveJournal(
    pool,
    lisbon,
    "Six jours entre Lisbonne et Sintra. Le tram 28 au lever du jour, un concert de fado au Coliseu, et la brume sur le palais de Pena le dernier matin.",
    "system",
  );
  created += 4;

  // Un voyage à préparer (checklist type, budget) et une idée sans dates.
  const japan = await createTrip(
    pool,
    { title: "Japon (démo)", destination: "Tokyo et Kyoto", startsOn: day(45), endsOn: day(59), budget: 4000, checklist: true },
    "system",
    today,
  );
  await addStop(
    pool,
    japan,
    {
      place: { name: "Tokyo (démo)", city: "Tokyo", countryCode: "JP", latitude: 35.6762, longitude: 139.6503 },
      arriveOn: day(45),
      leaveOn: day(52),
    },
    "system",
    today,
  );
  await addStop(
    pool,
    japan,
    {
      place: { name: "Kyoto (démo)", city: "Kyoto", countryCode: "JP", latitude: 35.0116, longitude: 135.7681 },
      arriveOn: day(52),
      leaveOn: day(59),
    },
    "system",
    today,
  );
  await createTrip(pool, { title: "Islande en hiver (démo)", destination: "Reykjavik, aurores boréales" }, "system", today);
  created += 2;

  // Billets de sortie : un film passé, un concert à venir.
  await createTicket(
    pool,
    {
      title: "Film au Cinéma Galeries (démo)",
      category: "cinema",
      city: "Bruxelles",
      countryCode: "BE",
      startsOn: day(-12),
      startsTime: "20:15",
      price: 11,
    },
    "system",
  );
  await createTicket(
    pool,
    {
      title: "Concert à Forest National (démo)",
      category: "concert",
      city: "Bruxelles",
      countryCode: "BE",
      startsOn: day(25),
      startsTime: "20:00",
      price: 58,
    },
    "system",
  );
  created += 2;

  // Bucket list : une ligne vécue pendant le voyage, les autres à vivre.
  const fado = await addBucketItem(pool, "Écouter du fado à Lisbonne (démo)", "system");
  await setBucketDone(pool, fado, true, "system", addDays(start, 2));
  for (const line of ["Voir une aurore boréale (démo)", "Marcher sur le Kumano Kodo (démo)", "Plonger avec des raies manta (démo)"])
    await addBucketItem(pool, line, "system");
  created += 4;

  // Objectifs de l'année (mesurés seuls) et un trophée à soi.
  await createLifeGoal(pool, { title: "Visiter 3 pays (démo)", year, metric: "countries", target: 3 }, "system");
  await createLifeGoal(
    pool,
    { title: "Six concerts dans l'année (démo)", year, metric: "tickets", ticketCategory: "concert", target: 6 },
    "system",
  );
  await createLifeGoal(pool, { title: "Cocher une ligne de la bucket list (démo)", year, metric: "bucket", target: 1 }, "system");
  await createTrophy(pool, { title: "Brevet de plongée Open Water (démo)", category: "vie", earnedOn: day(-90) }, "system");
  created += 4;

  // La vraie règle : visites notées, objectifs réévalués, trophées rattrapés (Portugal, bucket list, objectif atteint).
  const sweep = await trophySweep(pool, "automation:trophees-automatiques", today, false);
  created += sweep.awarded.length;

  // Récap de l'année (texte du cadre composé par SYLAS) et idée du mois (choisie sans IA).
  await saveYearRecap(pool, year, await yearStats(pool, year, today), null, "system");
  const month = today.slice(0, 7);
  if (!(await getMonthlyIdea(pool, month))) {
    const idea = fallbackIdea(await ideaCandidates(pool, month), month);
    if (idea)
      await saveMonthlyIdea(pool, { month, goalId: idea.id, reason: "Choisie par SYLAS (démonstration).", source: "sylas" }, "system");
  }
  return created;
}

/**
 * Notes et Homestead de démonstration (lot 7). Tout passe par les fonctions
 * des modules (mentions reliées, rappel du potager par la vraie fonction de
 * la règle) ; la première note, marquée « démo », rend l'ensemble rejouable.
 */
async function seedDemoKnowledge(): Promise<number> {
  if ((await pool.query(`SELECT 1 FROM items WHERE source = 'demo' AND external_id = 'demo-note-terrain'`)).rowCount) return 0;
  const month = Number(today.slice(5, 7));
  const around = (offset: number) => ((month - 1 + offset + 12) % 12) + 1;
  let created = 0;

  // Homestead : un espace par système vital, puis la maison et l'atelier.
  const space = async (name: string, input: Omit<Parameters<typeof createSpace>[1], "name">) => {
    created++;
    return createSpace(pool, { name, ...input }, "system");
  };
  const potager = await space("Potager (démo)", {
    zones: ["jardin", "nourriture"],
    phase: 1,
    priority: "high",
    status: "works",
    budget: 1500,
  });
  const eau = await space("Récupération d'eau de pluie (démo)", {
    zones: ["eau"],
    phase: 1,
    priority: "extreme",
    status: "funding",
    budget: 4000,
  });
  const toit = await space("Toiture solaire (démo)", { zones: ["energie", "maison"], phase: 2, status: "planning", budget: 18_000 });
  const compost = await space("Compost et toilettes sèches (démo)", { zones: ["dechets", "jardin"], phase: 2, budget: 600 });
  await space("Atelier bois (démo)", { zones: ["atelier"], phase: 3, priority: "low" });
  for (const [name, cost, status, spaceIds] of [
    ["Cuve enterrée 10 000 L (démo)", 2500, "chosen", [eau]],
    ["Bacs de culture en mélèze (démo)", 320, "bought", [potager]],
    ["Panneaux solaires 6 kWc (démo)", 9000, "idea", [toit]],
    ["Pompe et filtre (démo)", 650, "idea", [eau, potager]],
    ["Bacs à compost (démo)", 180, "installed", [compost]],
  ] as const) {
    await createElement(pool, { name, cost, status, spaceIds: [...spaceIds] }, "system");
    created++;
  }
  const plants: Parameters<typeof createPlant>[1][] = [
    {
      name: "Tomate cerise (démo)",
      status: "to_buy",
      cycle: "annual",
      sowMonths: [around(0), around(1)],
      plantMonths: [around(2)],
      harvestMonths: [around(4), around(5)],
      uses: ["edible"],
    },
    {
      name: "Framboisier (démo)",
      status: "established",
      cycle: "perennial",
      harvestMonths: [around(0), around(1)],
      uses: ["edible", "melliferous"],
    },
    { name: "Pommier (démo)", status: "planted", cycle: "tree", plantMonths: [11, 12], harvestMonths: [9, 10], uses: ["edible", "shade"] },
    {
      name: "Ail (démo)",
      status: "to_buy",
      cycle: "annual",
      plantMonths: [around(0)],
      harvestMonths: [around(8)],
      uses: ["edible", "repellent"],
    },
    { name: "Phacélie (démo)", status: "idea", cycle: "annual", sowMonths: [around(0)], uses: ["melliferous", "soil"] },
  ];
  for (const plant of plants) {
    await createPlant(pool, { ...plant, spaceId: potager }, "system");
    created++;
  }
  // La vraie fonction de la règle « Calendrier potager » : les tâches de ce mois.
  created += (await gardenReminders(pool, today, "system")).filter((r) => r.created).length;

  // Terrains : critères, trois annonces fictives, une notée.
  await saveCriteria(pool, { maxPrice: 150_000, minSurface: 5000, alertSenders: ["immoweb.be", "zimmo.be", "immovlan.be"] }, "system");
  const listing = async (url: string, locality: string, price: number, surfaceM2: number) => {
    created++;
    return (await createListing(pool, { url, locality, price, surfaceM2, site: "immo.example.test" }, "system")).id;
  };
  const best = await listing("https://immo.example.test/terrain/ciney-demo", "Ciney (démo)", 95_000, 8500);
  await updateListing(
    pool,
    best,
    {
      status: "to_visit",
      isolation: 4,
      access: 4,
      climate: 5,
      country: "Belgique",
      settlement: "hamlet",
      resilientTo: ["flood", "heatwave"],
    },
    "system",
  );
  await listing("https://immo.example.test/terrain/durbuy-demo", "Durbuy (démo)", 135_000, 6200);
  await listing("https://immo.example.test/terrain/gedinne-demo", "Gedinne (démo)", 70_000, 12_000);

  // Notes : la grille du terrain (épinglée), une note qui la mentionne, un modèle.
  const grid = await createNote(
    pool,
    {
      title: "Grille de critères du terrain (démo)",
      category: "Homestead",
      body: {
        type: "doc",
        content: [
          nodes.heading(2, "Indispensable"),
          nodes.bullets(["Au moins 5 000 m²", "Source ou nappe accessible", "Pas de zone inondable"]),
          nodes.heading(2, "À vérifier sur place"),
          nodes.tasks(["Orientation plein sud du potager", "Accès en hiver", "Distance du premier voisin"]),
        ],
      },
    },
    "system",
  );
  await pool.query(`UPDATE items SET source = 'demo', external_id = 'demo-note-terrain' WHERE id = $1`, [grid]);
  await updateNote(pool, grid, { pinned: true }, "system");
  await createNote(
    pool,
    {
      title: "Visite à Ciney : impressions (démo)",
      category: "Homestead",
      body: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Repris point par point la " },
              { type: "mention", attrs: { id: grid, label: "Grille de critères du terrain (démo)" } },
              { type: "text", text: ". Terrain calme, bonne exposition, chemin à empierrer." },
            ],
          },
        ],
      },
    },
    "system",
  );
  await createNote(
    pool,
    {
      title: "Idées de lecture (démo)",
      category: "Lecture",
      body: { type: "doc", content: [nodes.paragraph("Permaculture, autonomie en eau, construction en bois.")] },
    },
    "system",
  );
  await createNote(
    pool,
    {
      title: "Revue de la semaine",
      isTemplate: true,
      body: { type: "doc", content: [nodes.heading(2, "Ce qui a marché"), nodes.heading(2, "À changer")] },
    },
    "system",
  );
  created += 4;

  // Citations d'auteurs anciens (domaine public).
  for (const quote of [
    {
      text: "Ce n'est pas parce que les choses sont difficiles que nous n'osons pas, c'est parce que nous n'osons pas qu'elles sont difficiles.",
      author: "Sénèque",
      theme: "Courage",
    },
    { text: "Il faut cultiver notre jardin.", author: "Voltaire", theme: "Sagesse" },
    { text: "Rien n'est permanent, sauf le changement.", author: "Héraclite", theme: "Stoïcisme" },
  ]) {
    await createQuote(pool, { ...quote, language: "fr" }, "system");
    created++;
  }
  return created;
}

/**
 * Inventaire de démonstration (lot 8). Tout passe par les fonctions du
 * module (dates de lecture, prêts avec leur tâche de rappel) ; le premier
 * livre, marqué « démo », rend l'ensemble rejouable.
 */
async function seedDemoInventory(): Promise<number> {
  if ((await pool.query(`SELECT 1 FROM items WHERE source = 'demo' AND external_id = 'demo-livre-lu'`)).rowCount) return 0;
  return withTransaction(pool, async (client) => {
    let created = 0;
    const book = async (externalId: string | null, input: Parameters<typeof createBook>[1]) => {
      const { id } = await createBook(client, input, "system", { today });
      if (externalId) await markDemo(client, id, externalId);
      created++;
      return id;
    };
    await book("demo-livre-lu", {
      title: "Le Jardin d'hiver (démo)",
      authors: ["Autrice Exemple"],
      publisher: "Éditions Exemple",
      publishedYear: 2019,
      pages: 280,
      status: "read",
      rating: 5,
      startedOn: addDays(today, -75),
      finishedOn: addDays(today, -60),
      shelf: "Salon",
    });
    await book(null, {
      title: "Manuel du potager (démo)",
      authors: ["Auteur Fictif"],
      pages: 190,
      status: "reading",
      startedOn: addDays(today, -6),
    });
    const lent = await book(null, {
      title: "Traité de menuiserie (démo)",
      authors: ["Auteur Fictif", "Autrice Exemple"],
      status: "to_read",
    });
    await book(null, { title: "Roman d'été (démo)", authors: ["Autrice Exemple"], format: "ebook", status: "wishlist" });

    const object = async (input: Parameters<typeof createObject>[1]) => {
      created++;
      return createObject(client, input, "system");
    };
    const drill = await object({
      name: "Perceuse visseuse (démo)",
      category: "outil",
      room: "Garage",
      brand: "Marque Exemple",
      model: "PX-18",
      serial: "DEMO-0001",
      purchasedOn: addDays(today, -700),
      price: 129,
      value: 90,
      warrantyUntil: addDays(today, 20),
    });
    await object({
      name: "Téléviseur (démo)",
      category: "electronique",
      room: "Salon",
      brand: "Marque Exemple",
      purchasedOn: addDays(today, -400),
      price: 640,
      value: 450,
    });
    await object({ name: "Canapé (démo)", category: "mobilier", room: "Salon", price: 900, value: 600 });
    await object({ name: "Vélo de route (démo)", category: "vehicule", room: "Garage", collection: "Sport", value: 1200 });
    await object({ name: "Lampe ancienne (démo)", category: "art", room: "Bureau", collection: "Héritage" });

    await createWish(
      client,
      { name: "Casque antibruit (démo)", price: 199, priority: "high", url: "https://boutique.example.test/casque" },
      "system",
    );
    await createWish(client, { name: "Tente 3 places (démo)", price: 350, priority: "someday", category: "Voyage" }, "system");
    created += 2;

    await openLoan(client, lent, { personName: "Voisin (démo)", lentOn: addDays(today, -10), dueOn: addDays(today, 20) }, "system", today);
    await openLoan(client, drill, { personName: "Cousin (démo)", lentOn: addDays(today, -30), dueOn: addDays(today, -3) }, "system", today);
    return created;
  });
}

/**
 * Maison et Streameo de démonstration (lot 9). La maison est une COPIE posée
 * par la vraie fonction de lecture, sous un connecteur Home Assistant coupé
 * (aucun serveur derrière : un geste répond « pas branché ») ; il n'est pas
 * posé si un vrai Home Assistant est déjà branché. Les lectures passent par
 * la vraie réception du contrat Streameo v1 ; leurs identifiants rendent
 * l'ensemble rejouable.
 */
async function seedDemoHome(): Promise<number> {
  if ((await pool.query(`SELECT 1 FROM media_events_seen WHERE event_id = 'demo-streameo-1'`)).rowCount) return 0;
  let created = 0;
  if (!(await pool.query(`SELECT 1 FROM connectors WHERE id = 'home-assistant'`)).rowCount) {
    await pool.query(
      `INSERT INTO connectors (id, kind, label, config, enabled, sync_interval_minutes)
       VALUES ('home-assistant', 'home-assistant', 'Home Assistant (démo)', $1, false, 5)`,
      [JSON.stringify({ baseUrl: "http://homeassistant:8123", publicUrl: null, version: "2026.11.3" })],
    );
    const at = new Date().toISOString();
    const st = (entity_id: string, state: string, attributes: Record<string, unknown>) => ({
      entity_id,
      state,
      attributes,
      last_changed: at,
    });
    const states = [
      st("light.salon_demo", "on", { friendly_name: "Lampadaire du salon (démo)", brightness: 128 }),
      st("light.cuisine_demo", "off", { friendly_name: "Plafonnier cuisine (démo)" }),
      st("switch.cafetiere_demo", "off", { friendly_name: "Cafetière (démo)" }),
      st("climate.salon_demo", "heat", {
        friendly_name: "Thermostat (démo)",
        current_temperature: 20.5,
        temperature: 21,
        hvac_modes: ["off", "heat"],
      }),
      st("cover.volet_demo", "open", { friendly_name: "Volet du salon (démo)", current_position: 100, device_class: "shutter" }),
      st("lock.entree_demo", "locked", { friendly_name: "Porte d'entrée (démo)" }),
      st("sensor.bureau_demo", "19.5", {
        friendly_name: "Température du bureau (démo)",
        device_class: "temperature",
        unit_of_measurement: "°C",
      }),
      st("binary_sensor.fenetre_demo", "off", { friendly_name: "Fenêtre de la chambre (démo)", device_class: "window" }),
      st("scene.soiree_demo", "unknown", { friendly_name: "Soirée film (démo)" }),
      st("scene.absence_demo", "unknown", { friendly_name: "Absence (démo)" }),
      st("automation.reveil_demo", "on", { friendly_name: "Réveil en douceur (démo)" }),
      st("sensor.piscine_ph_demo", "7.8", { friendly_name: "pH de la piscine (démo)", unit_of_measurement: "pH" }),
      st("switch.pompe_piscine_demo", "on", { friendly_name: "Pompe de filtration (démo)" }),
      st("light.kiosque_demo", "off", { friendly_name: "Guirlandes du kiosque (démo)" }),
      st("automation.filtration_demo", "on", { friendly_name: "Filtration la nuit (démo)" }),
    ];
    const areas = new Map([
      ["light.salon_demo", "Salon"],
      ["climate.salon_demo", "Salon"],
      ["cover.volet_demo", "Salon"],
      ["light.cuisine_demo", "Cuisine"],
      ["switch.cafetiere_demo", "Cuisine"],
      ["sensor.bureau_demo", "Bureau"],
      ["binary_sensor.fenetre_demo", "Chambre"],
      ["lock.entree_demo", "Entrée"],
      ["sensor.piscine_ph_demo", "Piscine"],
      ["switch.pompe_piscine_demo", "Piscine"],
      ["automation.filtration_demo", "Piscine"],
      ["light.kiosque_demo", "Jardin"],
    ]);
    created += (await replaceSnapshot(pool, states, areas, "system")).entities;
    await updateHomeSettings(pool, { movieScene: "scene.soiree_demo", awayScene: "scene.absence_demo" }, "system");
  }
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const alex = { id: "demo-alex", name: "Alex" };
  const invite = { id: "demo-invite", name: "Invité" };
  const film = (id: string, title: string, year: number, minutes: number) => ({
    id,
    kind: "movie" as const,
    title: `${title} (démo)`,
    year,
    durationSeconds: minutes * 60,
  });
  const f1 = film("demo-film-1", "La Traversée", 2023, 112);
  const f2 = film("demo-film-2", "Nuit d'orage", 2019, 98);
  const f3 = film("demo-film-3", "Le Jardin d'hiver", 2024, 121);
  const ep = (n: number) => ({
    id: `demo-ep-${n}`,
    kind: "episode" as const,
    title: `Épisode ${n} (démo)`,
    seriesTitle: "Les Voisins (démo)",
    season: 1,
    episode: n,
    durationSeconds: 45 * 60,
  });
  const events = [
    { id: "demo-streameo-1", type: "started", at: ago(72), profile: alex, media: f1, positionSeconds: 0 },
    { id: "demo-streameo-2", type: "finished", at: ago(70), profile: alex, media: f1, positionSeconds: f1.durationSeconds },
    { id: "demo-streameo-3", type: "finished", at: ago(48), profile: alex, media: f2, positionSeconds: f2.durationSeconds },
    { id: "demo-streameo-4", type: "finished", at: ago(30), profile: alex, media: ep(1), positionSeconds: 2700 },
    { id: "demo-streameo-5", type: "finished", at: ago(29), profile: alex, media: ep(2), positionSeconds: 2700 },
    { id: "demo-streameo-6", type: "progress", at: ago(20), profile: alex, media: ep(3), positionSeconds: 1200 },
    { id: "demo-streameo-7", type: "paused", at: ago(3), profile: alex, media: f3, positionSeconds: 3100 },
    { id: "demo-streameo-8", type: "finished", at: ago(26), profile: invite, media: f2, positionSeconds: f2.durationSeconds },
  ];
  created += (await ingestPlayback(pool, { events }, "system")).accepted;
  return created;
}

/**
 * Plan 3D de démonstration (lot 10) : une maison méditerranéenne sur trois
 * niveaux, une annexe, une bibliothèque, un cloître et sa fontaine, un
 * kiosque, le potager, la serre, le verger, l'eau (citerne, piscine
 * naturelle, phyto-épuration, rigoles) et l'énergie (panneaux, batterie).
 * Tout passe par les fonctions du module ; un plan déjà posé n'est pas touché.
 */
async function seedDemoPlan(): Promise<number> {
  if ((await pool.query(`SELECT 1 FROM homestead_parts WHERE site = 'homestead' LIMIT 1`)).rowCount) return 0;
  let created = 0;
  const spaces = new Map((await listSpaces(pool)).map((s) => [s.name, s.id]));
  const part = async (input: Parameters<typeof createPart>[1]) => {
    created++;
    return createPart(pool, input, "system");
  };
  const spaceOf = async (partId: string) =>
    (await pool.query<{ space_id: string | null }>(`SELECT space_id FROM homestead_parts WHERE id = $1`, [partId])).rows[0]!.space_id!;

  // Un terrain qui descend doucement vers le sud (2,2 m sur 44 m) : les rigoles coulent.
  const terrain = await getTerrain(pool);
  const relief = flatRelief(terrain.width, terrain.depth, terrain.reliefStep).map((row, r) =>
    row.map(() => Math.round((terrain.depth - r * terrain.reliefStep) * 5)),
  );
  await saveRelief(pool, relief, "system");

  const maison = await part({
    kind: "building",
    name: "Maison principale (démo)",
    x: 8,
    y: 6,
    w: 16,
    d: 10,
    roof: "hip",
    arches: 5,
    phase: 1,
  });
  await addLevel(pool, maison, "up", "system");
  await addLevel(pool, maison, "down", "system");
  await updateSpace(pool, await spaceOf(maison), { status: "done", budget: 240_000 }, "system");
  const room = (name: string, level: number, x: number, y: number, w: number, d: number, haArea: string | null = null) =>
    part({ kind: "room", name, parentId: maison, level, x, y, w, d, haArea, plan: false });
  const cuisine = await room("Cuisine (démo)", 0, 8.5, 6.5, 6, 5, "Cuisine");
  const sejour = await room("Séjour (démo)", 0, 14.5, 6.5, 9, 9, "Salon");
  await room("Cellier (démo)", 0, 8.5, 11.5, 6, 4);
  const chambre = await room("Chambre (démo)", 1, 8.5, 6.5, 7, 5, "Chambre");
  const bureau = await room("Bureau (démo)", 1, 15.5, 6.5, 8, 5, "Bureau");
  await room("Salle de bain (démo)", 1, 8.5, 11.5, 6, 4);
  await room("Cave (démo)", -1, 8.5, 6.5, 15, 9);

  const annexe = await part({
    kind: "building",
    name: "Annexe (démo)",
    x: 30,
    y: 6,
    w: 8,
    d: 6,
    roof: "gable",
    material: "wood",
    phase: 2,
  });
  await updateSpace(pool, await spaceOf(annexe), { status: "works", budget: 35_000 }, "system");
  await part({
    kind: "building",
    name: "Bibliothèque (démo)",
    x: 41,
    y: 8,
    w: 8,
    d: 7,
    roof: "hip",
    material: "stone",
    arches: 3,
    phase: 4,
  });
  const cloitre = await part({ kind: "outdoor_room", name: "Cloître (démo)", x: 8, y: 21, w: 14, d: 14, phase: 3 });
  await updateSpace(pool, await spaceOf(cloitre), { status: "planning", budget: 60_000 }, "system");
  await part({ kind: "fountain", name: "Fontaine du cloître (démo)", x: 14, y: 27 });
  const kiosque = await part({ kind: "kiosk", name: "Kiosque (démo)", x: 29, y: 24, haArea: "Jardin", phase: 3 });
  await part({ kind: "path", name: "Allée d'entrée (démo)", x: 26, y: 0, w: 2, d: 22 });
  const potager = spaces.get("Potager (démo)") ?? null;
  const bacs = [
    await part({ kind: "garden_bed", name: "Bac 1 (démo)", x: 40, y: 30, spaceId: potager }),
    await part({ kind: "garden_bed", name: "Bac 2 (démo)", x: 40, y: 33, plan: false }),
    await part({ kind: "garden_bed", name: "Bac 3 (démo)", x: 40, y: 36, plan: false }),
  ];
  const serre = await part({ kind: "greenhouse", name: "Serre (démo)", x: 52, y: 27, phase: 2 });
  await part({ kind: "orchard", name: "Verger (démo)", x: 50, y: 5, w: 12, d: 10, phase: 2 });
  for (const [x, y] of [
    [3, 3],
    [3, 9],
    [3, 15],
    [24, 3],
  ] as const) {
    await part({ kind: "tree", name: "Cyprès (démo)", x, y, w: 1.6, d: 1.6, h: 7 });
  }
  await part({ kind: "tree", name: "Olivier (démo)", x: 33, y: 16, w: 4, d: 4, h: 4 });
  const citerne = await part({
    kind: "tank",
    name: "Citerne (démo)",
    x: 22,
    y: 18,
    spaceId: spaces.get("Récupération d'eau de pluie (démo)") ?? null,
  });
  const piscine = await part({ kind: "pool", name: "Piscine naturelle (démo)", x: 26, y: 33, haArea: "Piscine", phase: 3, steps: true });
  const phyto = await part({ kind: "water_treatment", name: "Phyto-épuration (démo)", x: 3, y: 37 });
  const solaire = await part({
    kind: "solar",
    name: "Panneaux solaires (démo)",
    x: 50,
    y: 38,
    spaceId: spaces.get("Toiture solaire (démo)") ?? null,
  });
  const batterie = await part({ kind: "battery", name: "Batterie (démo)", x: 38.5, y: 9 });
  const compost = await part({
    kind: "compost",
    name: "Compost (démo)",
    x: 35,
    y: 40,
    spaceId: spaces.get("Compost et toilettes sèches (démo)") ?? null,
  });

  // Estimations par jour, pièce par pièce.
  const flow = async (input: Parameters<typeof createFlow>[1]) => {
    created++;
    await createFlow(pool, input, "system");
  };
  await flow({ partId: cuisine, network: "power", direction: "consume", name: "Cuisson et froid", perDay: 4.2 });
  await flow({ partId: sejour, network: "power", direction: "consume", name: "Éclairage et écran", perDay: 1.5 });
  await flow({ partId: chambre, network: "power", direction: "consume", name: "Éclairage", perDay: 0.4 });
  await flow({ partId: bureau, network: "power", direction: "consume", name: "Ordinateur et NAS", perDay: 1.8 });
  await flow({ partId: maison, network: "heat", direction: "consume", name: "Chauffage (moyenne d'hiver)", perDay: 38 });
  await flow({ partId: maison, network: "water", direction: "consume", name: "Eau de la maison", perDay: 280 });
  await flow({ partId: cuisine, network: "waste", direction: "produce", name: "Épluchures", perDay: 1.2 });
  await flow({ partId: compost, network: "waste", direction: "consume", name: "Compostage", perDay: 1.2 });
  await flow({ partId: kiosque, network: "power", direction: "consume", name: "Guirlandes et lampadaires", perDay: 0.3 });
  await flow({ partId: piscine, network: "power", direction: "consume", name: "Pompe de filtration", perDay: 1.8 });
  await flow({ partId: piscine, network: "water", direction: "consume", name: "Évaporation", perDay: 40 });
  await flow({ partId: solaire, network: "power", direction: "produce", name: "Production moyenne", perDay: 16 });
  await flow({ partId: batterie, network: "power", direction: "store", name: "Batterie", capacity: 15 });
  await flow({ partId: citerne, network: "water", direction: "produce", name: "Pluie récupérée", perDay: 220 });
  await flow({ partId: citerne, network: "water", direction: "store", name: "Réserve", capacity: 10_000 });
  await flow({ partId: phyto, network: "water", direction: "produce", name: "Eau épurée", perDay: 250 });
  await flow({ partId: serre, network: "water", direction: "consume", name: "Arrosage", perDay: 30 });
  for (const bac of bacs) await flow({ partId: bac, network: "water", direction: "consume", name: "Arrosage", perDay: 20 });

  // Réseaux tracés.
  for (const [kind, points] of [
    [
      "rigole",
      [
        [15, 29],
        [15, 36],
        [24, 38],
        [39, 38],
      ],
    ],
    [
      "rigole",
      [
        [23, 21],
        [30, 22],
        [38, 31],
      ],
    ],
    [
      "rain",
      [
        [20, 16],
        [23, 19],
      ],
    ],
    [
      "grey",
      [
        [10, 16],
        [7, 37],
      ],
    ],
    [
      "treated",
      [
        [9, 40],
        [26, 36],
      ],
    ],
    [
      "irrigation",
      [
        [24, 21],
        [40, 31],
      ],
    ],
    [
      "production",
      [
        [52, 38],
        [39, 10],
      ],
    ],
    [
      "distribution",
      [
        [38.5, 10],
        [24, 11],
      ],
    ],
    [
      "compost",
      [
        [37, 40],
        [43, 38],
      ],
    ],
  ] as const) {
    await createLine(pool, { kind, points: points.map((p) => [p[0], p[1]] as [number, number]) }, "system");
    created++;
  }

  // Entretien : la piscine au calendrier et sur capteur, la citerne deux fois par an.
  await createMaintenance(
    pool,
    { partId: piscine, title: "Nettoyer le skimmer", trigger: "calendar", everyDays: 7, months: [5, 6, 7, 8, 9] },
    "system",
  );
  await createMaintenance(
    pool,
    {
      partId: piscine,
      title: "Corriger le pH",
      trigger: "sensor",
      entityId: "sensor.piscine_ph_demo",
      minValue: 7,
      maxValue: 7.6,
      action: "notify",
    },
    "system",
  );
  await createMaintenance(
    pool,
    { partId: citerne, title: "Nettoyer le filtre de la citerne", trigger: "calendar", everyDays: 180 },
    "system",
  );
  created += 3;

  // Chauffage : trois options à comparer.
  await createHeatOption(pool, { kind: "heat_pump", name: "Pompe à chaleur air-eau", install: 12_000 }, "system");
  await createHeatOption(pool, { kind: "wood_stove", name: "Poêle de masse (bois du terrain)", install: 9_000, freeShare: 60 }, "system");
  await createHeatOption(pool, { kind: "geothermal", name: "Géothermie", install: 26_000 }, "system");
  created += 3;
  return created;
}

/**
 * Trouvailles de démonstration (lot 11) : quelques équipements, idées et
 * liens rangés par thème et par espace, et deux trouvailles « à trier » dont
 * une avec la proposition de Claude (posée telle quelle : rien ne part chez
 * Claude pendant le semis). Des liens fictifs : aucun aperçu ne se lit.
 */
/**
 * Lot 12 : « Chez moi » (un appartement de démonstration, son salon, son
 * bureau, deux meubles), une salle de lecture dans la bibliothèque du
 * Homestead, des livres de genres variés, puis le pré-tri dans les deux
 * maisons. Ne tourne que si « Chez moi » est encore vide.
 */
async function seedDemoLibrary(): Promise<number> {
  if ((await pool.query(`SELECT 1 FROM homestead_parts WHERE site = 'home' LIMIT 1`)).rowCount) return 0;
  let created = 0;
  const part = async (input: Parameters<typeof createPart>[1]) => {
    created++;
    return createPart(pool, input, "system");
  };
  await updateHomeTerrain(pool, { width: 16, depth: 12 }, "system");
  const flat = await part({ site: "home", kind: "building", name: "Appartement (démo)", x: 1, y: 1, w: 14, d: 10, roof: "flat" });
  const salon = await part({ site: "home", kind: "room", name: "Salon (démo)", parentId: flat, x: 1, y: 1, w: 8, d: 6 });
  const bureau = await part({ site: "home", kind: "room", name: "Bureau (démo)", parentId: flat, x: 9, y: 1, w: 6, d: 5 });
  const salonCase = await part({
    site: "home",
    kind: "furniture",
    name: "Bibliothèque du salon (démo)",
    parentId: salon,
    x: 1.3,
    y: 1.2,
    w: 1.6,
    d: 0.32,
    h: 2,
    layout: { columns: 2, rows: 6 },
  });
  await part({
    site: "home",
    kind: "furniture",
    name: "Étagère du bureau (démo)",
    parentId: bureau,
    x: 9.3,
    y: 1.2,
    w: 0.8,
    d: 0.3,
    h: 1.2,
    layout: { columns: 1, rows: 3 },
  });
  // Au Homestead : une salle de lecture dans la bibliothèque, et sa grande bibliothèque.
  const library = (
    await pool.query<{ id: string }>(`SELECT id FROM homestead_parts WHERE name = 'Bibliothèque (démo)' AND site = 'homestead'`)
  ).rows[0]?.id;
  if (library) {
    const reading = await part({
      kind: "room",
      name: "Salle de lecture (démo)",
      parentId: library,
      x: 41.5,
      y: 8.5,
      w: 7,
      d: 6,
      plan: false,
    });
    await part({
      kind: "furniture",
      name: "Grande bibliothèque (démo)",
      parentId: reading,
      x: 41.8,
      y: 8.7,
      w: 2.4,
      d: 0.35,
      h: 2.4,
      layout: { columns: 3, rows: 7 },
    });
  }

  // Des livres de genres variés (couleurs de dos fixées : la démo n'a pas de couvertures).
  const books: [string, string, number, BookGenre, Binding, string][] = [
    ["Les Marées d'automne (démo)", "Autrice Exemple", 320, "novel", "paperback", "#2f4a63"],
    ["Le Cinquième Témoin (démo)", "Auteur Fictif", 410, "crime", "pocket", "#7c3b3b"],
    ["Brume sur le quai (démo)", "Autrice Exemple", 290, "crime", "pocket", "#3e5e5a"],
    ["Les Lunes de verre (démo)", "Auteur Fictif", 520, "sf", "paperback", "#4e3f63"],
    ["Histoire des jardins (démo)", "Historienne Exemple", 380, "history", "hardcover", "#6b5440"],
    ["Petite philosophie du feu (démo)", "Penseur Fictif", 180, "philosophy", "pocket", "#8a6a2e"],
    ["Cuisine du potager (démo)", "Cheffe Exemple", 240, "cooking", "large", "#5b6b3a"],
    ["L'Autonomie au quotidien (démo)", "Auteur Fictif", 300, "nature", "paperback", "#3f6b45"],
    ["Bâtir en pierre sèche (démo)", "Maçon Exemple", 220, "practical", "hardcover", "#7a4e3a"],
    ["Voyage en Méditerranée (démo)", "Autrice Exemple", 260, "travel", "paperback", "#2e5a7a"],
    ["Carnets d'architecture (démo)", "Architecte Fictive", 200, "art", "large", "#4a4a4a"],
    ["Le Gardien du phare (démo)", "Dessinatrice Exemple", 64, "comics", "comic", "#b5651d"],
  ];
  const ids: string[] = [];
  for (const [title, author, pages, genre, binding, color] of books) {
    const { id } = await createBook(pool, { title, authors: [author], pages, genre, binding, status: "read" }, "system", { today });
    await pool.query(`UPDATE books SET spine_color = $2 WHERE item_id = $1`, [id, color]);
    ids.push(id);
    created++;
  }
  // Deux livres sans genre, avec une proposition à valider (comme le ferait le worker).
  for (const [title, author, proposal, source] of [
    ["Le Silence des sources (démo)", "Auteur Fictif", "novel", "claude"],
    ["Plantes compagnes (démo)", "Botaniste Exemple", "nature", "openlibrary"],
  ] as const) {
    const { id } = await createBook(pool, { title, authors: [author], pages: 200, status: "to_read" }, "system", { today });
    await recordGenreProposal(pool, id, { genre: proposal, source }, "system");
    created++;
  }
  // Les livres du lot 8 ont aussi leur genre.
  await pool.query(
    `UPDATE books b SET genre = CASE WHEN i.title LIKE 'Manuel du potager%' THEN 'nature' WHEN i.title LIKE 'Traité de menuiserie%' THEN 'practical' ELSE 'novel' END
       FROM items i WHERE i.id = b.item_id AND i.source = 'demo' AND b.genre IS NULL AND b.genre_proposal IS NULL`,
  );
  // La première colonne du salon : les romans en haut.
  const [top] = await listShelves(pool, { partIds: [salonCase] });
  if (top) await updateShelf(pool, top.id, { genre: "novel" }, "system");
  await applyShelving(pool, { site: "home", keepPlaced: false }, "system");
  await applyShelving(pool, { site: "homestead", keepPlaced: false }, "system");
  return created;
}

/**
 * Lot 12B : une commode Louis XV qui est un objet (chez moi et, prévue, au
 * Homestead), une table de ferme, des antiquités et objets posés sur les
 * étagères et les dessus, et leur place prévue au Homestead — de quoi remplir
 * le plan de déménagement (cartons, fragiles, objet trop grand, sans place).
 */
async function seedDemoObjectsInFurniture(): Promise<number> {
  if ((await pool.query(`SELECT 1 FROM homestead_parts WHERE object_id IS NOT NULL LIMIT 1`)).rowCount) return 0;
  const salon = (await pool.query<{ id: string }>(`SELECT id FROM homestead_parts WHERE name = 'Salon (démo)' AND site = 'home'`)).rows[0]
    ?.id;
  const bureau = (await pool.query<{ id: string }>(`SELECT id FROM homestead_parts WHERE name = 'Bureau (démo)' AND site = 'home'`)).rows[0]
    ?.id;
  const reading = (await pool.query<{ id: string }>(`SELECT id FROM homestead_parts WHERE name = 'Salle de lecture (démo)'`)).rows[0]?.id;
  if (!salon || !bureau) return 0;
  let created = 0;
  const sub = async (top: string, name: string) =>
    (
      await pool.query<{ id: string }>(
        `SELECT c.id FROM object_categories c JOIN object_categories p ON p.id = c.parent_id WHERE p.code = $1 AND c.name = $2`,
        [top, name],
      )
    ).rows[0]?.id ?? null;
  const object = async (input: Parameters<typeof createObject>[1]) => {
    created++;
    return createObject(pool, input, "system");
  };
  const commode = await object({
    name: "Commode Louis XV (démo)",
    categoryId: await sub("antiquite", "Mobilier ancien"),
    widthCm: 120,
    heightCm: 88,
    depthCm: 55,
    value: 3200,
    room: "Salon",
  });
  const table = await object({
    name: "Table de ferme (démo)",
    categoryId: await sub("mobilier", "Tables"),
    widthCm: 180,
    heightCm: 76,
    depthCm: 85,
    value: 450,
    room: "Bureau",
  });
  const clock = await object({
    name: "Pendule de cheminée (démo)",
    categoryId: await sub("antiquite", "Horlogerie"),
    widthCm: 28,
    heightCm: 40,
    depthCm: 14,
    fragile: true,
    value: 900,
  });
  const vase = await object({
    name: "Vase en faïence (démo)",
    categoryId: await sub("antiquite", "Céramique et porcelaine"),
    widthCm: 16,
    heightCm: 26,
    depthCm: 16,
    fragile: true,
    value: 180,
  });
  const grinder = await object({
    name: "Moulin à café ancien (démo)",
    categoryId: await sub("utilitaire", "Cuisine"),
    widthCm: 14,
    heightCm: 22,
    depthCm: 14,
  });
  const poster = await object({
    name: "Affiche de voyage encadrée (démo)",
    categoryId: await sub("art", "Affiches et estampes"),
    widthCm: 70,
    heightCm: 100,
    depthCm: 3,
  });
  const lamp = await object({
    name: "Lampe de bureau (démo)",
    categoryId: await sub("mobilier", "Luminaires"),
    widthCm: 18,
    heightCm: 45,
    depthCm: 18,
  });
  const part = async (input: Parameters<typeof createPart>[1]) => {
    created++;
    return createPart(pool, input, "system");
  };
  const homeCommode = await part({
    site: "home",
    kind: "furniture",
    furnitureStyle: "cabinet",
    objectId: commode,
    name: "Commode du salon (démo)",
    parentId: salon,
    x: 4,
    y: 1.2,
    w: 1.2,
    d: 0.55,
    h: 0.88,
  });
  const homeTable = await part({
    site: "home",
    kind: "furniture",
    furnitureStyle: "table",
    objectId: table,
    name: "Table du bureau (démo)",
    parentId: bureau,
    x: 11,
    y: 3,
    w: 1.8,
    d: 0.85,
    h: 0.76,
  });
  const homeSalonCase = (
    await pool.query<{ id: string }>(`SELECT id FROM homestead_parts WHERE name = 'Bibliothèque du salon (démo)' AND site = 'home'`)
  ).rows[0]?.id;
  const shelvesOf = async (partId: string) => listShelves(pool, { partIds: [partId] });
  const put = async (itemId: string, shelfId: string | undefined) => {
    if (shelfId) await placeItem(pool, { itemId, shelfId, position: null }, "system");
  };
  // Chez moi : la pendule et le vase sur la commode (son étagère du haut), le moulin dans la bibliothèque, la lampe sur la table.
  await put(clock, (await shelvesOf(homeCommode))[0]?.id);
  await put(vase, (await shelvesOf(homeCommode))[0]?.id);
  if (homeSalonCase) await put(grinder, (await shelvesOf(homeSalonCase)).at(-1)?.id);
  await put(lamp, (await shelvesOf(homeTable))[0]?.id);
  await put(poster, (await shelvesOf(homeCommode)).at(-1)?.id);
  if (reading) {
    // Au Homestead : la même commode, prévue dans la salle de lecture, et la place de chaque objet (sauf la lampe).
    const thereCommode = await part({
      kind: "furniture",
      furnitureStyle: "cabinet",
      objectId: commode,
      name: "Commode de la salle de lecture (démo)",
      parentId: reading,
      x: 45,
      y: 8.7,
      w: 1.2,
      d: 0.55,
      h: 0.88,
    });
    const big = (await pool.query<{ id: string }>(`SELECT id FROM homestead_parts WHERE name = 'Grande bibliothèque (démo)'`)).rows[0]?.id;
    await put(clock, (await shelvesOf(thereCommode))[0]?.id);
    await put(vase, (await shelvesOf(thereCommode))[0]?.id);
    await put(poster, (await shelvesOf(thereCommode)).at(-1)?.id);
    if (big) await put(grinder, (await shelvesOf(big)).at(-1)?.id);
  }
  return created;
}

/**
 * Graphe des notes : des notes du Homestead, de lecture et du quotidien qui se
 * citent, et qui mentionnent une tâche, un livre et un contact de la
 * démonstration — de quoi voir des grappes et des notes très reliées.
 */
async function seedDemoNoteGraph(): Promise<number> {
  if ((await pool.query(`SELECT 1 FROM items WHERE source = 'demo' AND external_id = 'demo-note-graphe'`)).rowCount) return 0;
  const find = async (sql: string) => (await pool.query<{ id: string; title: string }>(sql)).rows[0] ?? null;
  const grid = await find(`SELECT id, title FROM items WHERE source = 'demo' AND external_id = 'demo-note-terrain'`);
  const reading = await find(`SELECT id, title FROM items WHERE kind = 'note' AND title = 'Idées de lecture (démo)'`);
  const task = await find(`SELECT id, title FROM items WHERE kind = 'task' AND archived_at IS NULL ORDER BY created_at LIMIT 1`);
  const book = await find(`SELECT id, title FROM items WHERE kind = 'book' AND archived_at IS NULL ORDER BY title LIMIT 1`);
  const person = await find(`SELECT id, title FROM items WHERE kind = 'person' AND archived_at IS NULL ORDER BY title LIMIT 1`);
  const mention = (t: { id: string; title: string } | null) =>
    t
      ? [
          { type: "mention", attrs: { id: t.id, label: t.title } },
          { type: "text", text: " " },
        ]
      : [];
  const ids = new Map<string, { id: string; title: string }>();
  const note = async (key: string, title: string, category: string, text: string, links: ({ id: string; title: string } | null)[]) => {
    const id = await createNote(
      pool,
      {
        title,
        category,
        body: {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: `${text} ` }, ...links.flatMap(mention)] }],
        },
      },
      "system",
    );
    ids.set(key, { id, title });
    return ids.get(key)!;
  };
  const water = await note("eau", "Autonomie en eau (démo)", "Homestead", "Citerne, puits, toilettes sèches. Voir", [grid, reading]);
  const sun = await note("soleil", "Panneaux solaires (démo)", "Homestead", "Orientation sud, batterie, autoconsommation.", [grid]);
  const garden = await note("potager", "Potager en buttes (démo)", "Homestead", "Buttes, paillage, arrosage depuis la citerne :", [
    water,
    grid,
    task,
  ]);
  const hens = await note("poules", "Poulailler (démo)", "Homestead", "Six poules, rotation avec le potager :", [garden]);
  const wood = await note("bois", "Chauffage au bois (démo)", "Homestead", "Poêle de masse, réserve de deux hivers.", [sun]);
  await note("budget", "Budget de l'installation (démo)", "Homestead", "Postes principaux :", [water, sun, garden, hens, wood]);
  const perma = await note("perma", "Notes de lecture : permaculture (démo)", "Lecture", "Zones, secteurs, buttes.", [
    book,
    garden,
    reading,
  ]);
  await note("eau-livre", "Notes de lecture : l'eau (démo)", "Lecture", "Récupération et filtration.", [water, perma]);
  await note("club", "Saison du club (démo)", "Associatif", "Calendrier, subsides, matériel. Contact :", [person, task]);
  await note("semaine", "Revue de la semaine du lundi (démo)", "Quotidien", "Ce qui a avancé :", [garden, task]);
  await note("idees", "Idées en vrac (démo)", "Quotidien", "Une pergola, un four à pain.", []);
  await pool.query(`UPDATE items SET source = 'demo', external_id = 'demo-note-graphe' WHERE id = $1`, [ids.get("budget")!.id]);
  return ids.size;
}

async function seedDemoFinds(): Promise<number> {
  if ((await pool.query(`SELECT 1 FROM homestead_finds f JOIN items i ON i.id = f.item_id WHERE i.archived_at IS NULL LIMIT 1`)).rowCount)
    return 0;
  const spaces = new Map((await listSpaces(pool)).map((s) => [s.name, s.id]));
  const find = async (input: Parameters<typeof createFind>[1]) => (await createFind(pool, input, "system")).id;
  const ids = [
    await find({
      title: "Lagon naturel (démo)",
      kind: "product",
      theme: "water",
      status: "shortlisted",
      spaceId: spaces.get("Piscine naturelle (démo)") ?? null,
      url: "https://lagon.example.test/",
      pros: "Sans chlore\nIntégré au paysage",
      cons: "Entretien biologique\nGrande surface",
      notes: "Piscine naturelle à filtration par les plantes.",
    }),
    await find({
      title: "Batterie murale 13,5 kWh (démo)",
      kind: "product",
      theme: "energy",
      shelf: "Batteries — Maison",
      status: "to_review",
      spaceId: spaces.get("Toiture solaire (démo)") ?? null,
      url: "https://batterie.example.test/",
      price: 10_500,
      pros: "Application complète",
      cons: "Installateur certifié obligatoire",
    }),
    await find({
      title: "Poêle de masse (démo)",
      kind: "product",
      theme: "climate",
      status: "chosen",
      url: "https://poele.example.test/",
      pros: "Bois du terrain\nChaleur douce toute la journée",
    }),
    await find({
      title: "Composteur 48 h (démo)",
      kind: "product",
      theme: "garden",
      status: "to_review",
      spaceId: spaces.get("Compost et toilettes sèches (démo)") ?? null,
      url: "https://compost.example.test/",
      cons: "Prix élevé",
    }),
    await find({
      title: "Abri à chauves-souris (démo)",
      kind: "product",
      theme: "garden",
      status: "owned",
      spaceId: spaces.get("Potager (démo)") ?? null,
      pros: "Mille insectes par heure",
    }),
    await find({ title: "Mur de cartes anciennes dans l'entrée (démo)", kind: "idea", theme: "decor", status: "shortlisted" }),
    await find({ title: "Galerie couverte en tuiles (démo)", kind: "idea", theme: "building", status: "to_review" }),
    await find({ title: "Stations de charge dans chaque pièce (démo)", kind: "idea", theme: "tech", status: "to_review" }),
    await find({
      title: "Plan intérieur en ligne (démo)",
      kind: "resource",
      theme: "design",
      status: "to_review",
      url: "https://plan.example.test/",
    }),
    await find({
      title: "Primes à la rénovation (démo)",
      kind: "resource",
      theme: "other",
      status: "to_review",
      url: "https://primes.example.test/",
    }),
  ];
  const inbox = await captureFind(pool, { input: "https://sauna.example.test/panoramique un sauna avec vue" }, "share", "system");
  await pool.query(`UPDATE homestead_finds SET preview_status = 'skipped' WHERE item_id = $1`, [inbox.id]);
  await recordProposal(pool, inbox.id, {
    proposal: {
      kind: "product",
      theme: "wellness",
      title: "Sauna panoramique (démo)",
      spaceId: spaces.get("Piscine naturelle (démo)") ?? null,
      elementId: null,
      priceCents: null,
      summary: "Un sauna en bois avec une grande vitre, à côté de la piscine.",
    },
  });
  const idea = await captureFind(pool, { input: "un projecteur d'aurore boréale pour la chambre" }, "voice", "system");
  await pool.query(`UPDATE homestead_finds SET proposal_status = 'skipped' WHERE item_id = $1`, [idea.id]);
  return ids.length + 2;
}

/**
 * Lot 14B : de quoi remplir les fenêtres Tigerstorm et Prêt. Tout est fictif
 * et marqué « (démo) » ; rien n'est ajouté si une ligne existe déjà.
 */
async function seedDemoProjects(): Promise<number> {
  if ((await pool.query(`SELECT 1 FROM project_funding WHERE name LIKE '%(démo)' LIMIT 1`)).rowCount) return 0;
  const year = new Date().getFullYear();
  const funding: Parameters<typeof createFunding>[1][] = [
    {
      contextId: "tigerstorm",
      kind: "sponsor",
      name: "Sponsor A (démo)",
      amountEur: 6000,
      perYear: true,
      payment: "mars et septembre",
      since: `${year - 3}-09-01`,
      endsOn: `${year + 1}-06-30`,
      nextOn: `${year + 1}-03-01`,
      conditions: "Logo sur les maillots, deux matchs à leur nom",
    },
    { contextId: "tigerstorm", kind: "sponsor", name: "Sponsor B (démo)", amountEur: 3000, perYear: true, payment: "chaque trimestre" },
    {
      contextId: "tigerstorm",
      kind: "subsidy",
      name: "Subside régional (démo)",
      amountEur: 6000,
      nextStep: "Rapport d'utilisation",
      nextOn: `${year + 1}-01-15`,
    },
    {
      contextId: "tigerstorm",
      kind: "subsidy",
      name: "Subside communal (démo)",
      amountEur: 2000,
      nextStep: "Nouvelle demande",
      nextOn: `${year + 1}-09-30`,
    },
  ];
  for (const f of funding) await createFunding(pool, f, "system");
  // Une quarantaine de journées de coach, le samedi, depuis janvier.
  let days = 0;
  for (let d = new Date(Date.UTC(year, 0, 3)); d < new Date() && days < 40; d.setUTCDate(d.getUTCDate() + 7), days++) {
    await createAllowance(
      pool,
      {
        kind: "volunteer_coach",
        day: d.toISOString().slice(0, 10),
        amountEur: 44.02,
        contextId: "tigerstorm",
        note: "Entraînement (démo)",
      },
      "system",
    );
  }
  await createPayout(
    pool,
    { contextId: "pret", kind: "royalties", paidOn: `${year}-03-12`, grossEur: 3000, withholdingRate: 0.15, note: "(démo)" },
    "system",
  );
  await createPayout(
    pool,
    { contextId: "pret", kind: "dividend", paidOn: `${year}-06-20`, grossEur: 2000, withholdingRate: 0.3, note: "(démo)" },
    "system",
  );
  await createPayout(
    pool,
    { contextId: "pret", kind: "royalties", paidOn: `${year - 1}-11-10`, grossEur: 2500, withholdingRate: 0.15, note: "(démo)" },
    "system",
  );
  return funding.length + days + 3;
}
