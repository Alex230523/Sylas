/**
 * npm run demo:seed — données de démonstration pour le développement et la CI.
 *
 * Tout est FICTIF (source « demo », domaines example.test) :
 * - quelques éléments des modules à venir (mail, organisation, note…) ;
 * - lot 1 : un agenda de démonstration (connecteur coupé, deux calendriers
 *   locaux), des événements de la semaine, un projet et des tâches dans
 *   toutes les vues (aujourd'hui, à trier, en attente, un jour…).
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

if (process.env.NODE_ENV === "production" && !process.argv.includes("--force")) {
  console.error("demo:seed refuse de tourner en production (données fictives).");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: databaseUrl(), application_name: "sylas-demo-seed" });
const today = localDate();

// ── Éléments des modules à venir (mails, CRM, notes…) ────────────────────
const items: { key: string; kind: ItemKind; title: string; summary?: string; contextId: string; occurredAt?: Date }[] = [
  {
    key: "mail-licences",
    kind: "mail",
    title: "Licences 2027 à valider",
    summary: "Mail fictif : la fédération demande de valider les licences.",
    contextId: "tigerstorm",
  },
  { key: "federation", kind: "organization", title: "Fédération (démo)", contextId: "tigerstorm" },
  {
    key: "pret",
    kind: "app_request",
    title: "Utilisateur Prêt : accès bloqué",
    summary: "Demande fictive reçue par mail.",
    contextId: "pret",
  },
  {
    key: "terrain",
    kind: "note",
    title: "Grille de critères du terrain",
    summary: "Surface, prix, isolement, accès, risques climatiques.",
    contextId: "homestead",
  },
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

async function known(client: pg.PoolClient, externalId: string): Promise<string | undefined> {
  return (await client.query<{ id: string }>(`SELECT id FROM items WHERE source = 'demo' AND external_id = $1`, [externalId])).rows[0]?.id;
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
