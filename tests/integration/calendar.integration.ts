import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { listEvents } from "@/lib/events/events";
import { listLinks } from "@/lib/items/links";
import { createLogger } from "@/lib/logger";
import { listNotifications } from "@/lib/notifications/notifications";
import { withTransaction } from "@/lib/db";
import { listCalendars, updateCalendar } from "@/domains/calendar/calendars";
import {
  busyBetween,
  createLocalEvent,
  deleteLocalEvent,
  deleteOccurrence,
  eventConflict,
  getCalendarEvent,
  listOccurrences,
  resolveConflict,
  updateLocalEvent,
} from "@/domains/calendar/events";
import { pullCalendars, pushOutbox } from "@/domains/calendar/sync";
import { listOutboxAttention, retryOutboxEntry } from "@/domains/calendar/outbox";
import { createTask, getTask, listTasks, listUnscheduledTasks } from "@/domains/tasks/tasks";
import { prepareUpcomingEvents } from "@/automations/event-preparation";
import { planTaskInCalendar, unplanTask } from "@/automations/plan-task";
import { eventNature, eventToTask, taskToEvent } from "@/automations/event-task";
import { assignTaskToFlow, createFlowBlock } from "@/domains/calendar/flow";
import { getAction } from "@/actions/registry";
import { icloudCalDavConnector } from "@/connectors/icloud-caldav";
import { pcmCalendar } from "@/connectors/pcm-calendar";
import { connectICloud, connectPcmFeed } from "@/connectors/calendar-accounts";
import { runConnectorPush, runConnectorSync } from "@/connectors/runner";
import { getConnector } from "@/connectors/store";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeCalendarServer, sampleEvent } from "../support/fake-calendar";

/**
 * Agenda dans les deux sens (ADR 0014) contre un faux serveur CalDAV :
 * lecture incrémentale, envoi conditionnel, conflits, pannes, lecture
 * seule ; connecteurs iCloud et Powerchair Manager ; glisser une tâche ;
 * modèles de préparation sur de vrais événements.
 */
let db: TestDatabase;
let server: FakeCalendarServer;
let home: string;
let club: string;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const actor = "connector:icloud" as const;
const NOW = new Date("2026-11-02T08:00:00Z");

async function pull() {
  return withTransaction(db.pool, (client) => pullCalendars(client, "icloud", server, { actor, now: NOW }));
}
async function push() {
  return pushOutbox(db.pool, "icloud", async () => server, { actor });
}

beforeAll(async () => {
  db = await createTestDatabase("calendar");
  server = new FakeCalendarServer();
  home = server.addCalendar("home", "Calendrier", { color: "#34AADCFF" });
  club = server.addCalendar("club", "Tigerstorm");
  server.putDirectly(
    home,
    "rdv.ics",
    sampleEvent({
      uid: "rdv@example.test",
      summary: "Rendez-vous banque",
      start: "20261103T100000",
      end: "20261103T110000",
      location: "Agence",
    }),
  );
  server.putDirectly(
    home,
    "conge.ics",
    sampleEvent({ uid: "conge@example.test", summary: "Congé", start: "20261106", end: "20261107", allDay: true }),
  );
  server.putDirectly(
    club,
    "train.ics",
    sampleEvent({
      uid: "train@example.test",
      summary: "Entraînement",
      start: "20261102T180000",
      end: "20261102T193000",
      rrule: "FREQ=WEEKLY;BYDAY=MO",
    }),
  );
  // Le connecteur doit exister (clé étrangère des calendriers), comme après « Connecter Apple Calendar ».
  await connectICloud(
    db.pool,
    keyring,
    { username: "alex@example.test", password: "abcd-efgh-ijkl-mnop" },
    "owner",
    {},
    async () => server,
  );
});
afterAll(async () => {
  await db?.drop();
});
beforeEach(() => {
  server.failWrites = null;
  server.loseNextResponse = false;
  server.omitEtags = false;
});

describe("lecture", () => {
  it("découvre les calendriers, choisit un calendrier par défaut et range les événements", async () => {
    const counts = await pull();
    expect(counts).toMatchObject({ created: 3, updated: 0, deleted: 0 });
    const calendars = await listCalendars(db.pool);
    expect(calendars.map((c) => [c.displayName, c.isDefault, c.remoteColor])).toEqual([
      ["Calendrier", true, "#34AADC"],
      ["Tigerstorm", false, null],
    ]);
    const week = await listOccurrences(db.pool, new Date("2026-11-02T00:00:00Z"), new Date("2026-11-09T00:00:00Z"));
    expect(week.map((o) => o.title)).toEqual(["Congé", "Entraînement", "Rendez-vous banque"]);
    expect(week.find((o) => o.title === "Entraînement")!.recurring).toBe(true);
  });

  it("dit ce qui occupe déjà un moment, avant de poser une tâche par-dessus", async () => {
    const week = await listOccurrences(db.pool, new Date("2026-11-02T00:00:00Z"), new Date("2026-11-09T00:00:00Z"));
    const rdv = week.find((o) => o.title === "Rendez-vous banque")!;
    // Une demi-heure qui chevauche la fin du rendez-vous.
    const overlap = await busyBetween(db.pool, new Date(rdv.end.getTime() - 30 * 60_000), new Date(rdv.end.getTime() + 30 * 60_000));
    expect(overlap.timed.map((b) => b.title)).toEqual(["Rendez-vous banque"]);
    expect(overlap.allDay).toEqual([]);
    // Juste après : libre (la fin est exclue).
    const after = await busyBetween(db.pool, rdv.end, new Date(rdv.end.getTime() + 60 * 60_000));
    expect(after.timed).toEqual([]);
    // Le jour du congé : pas d'heure prise, mais le congé se signale.
    const leave = await busyBetween(db.pool, new Date("2026-11-06T09:00:00Z"), new Date("2026-11-06T10:00:00Z"));
    expect(leave).toEqual({ timed: [], allDay: ["Congé"] });
  });

  it("ne relit rien si rien n'a changé (ctag), puis suit les modifications et suppressions de l'iPhone", async () => {
    server.calls.length = 0;
    expect(await pull()).toMatchObject({ created: 0, updated: 0, deleted: 0 });
    expect(server.calls.filter((c) => c.startsWith("list"))).toHaveLength(0);

    server.putDirectly(
      home,
      "rdv.ics",
      sampleEvent({ uid: "rdv@example.test", summary: "Rendez-vous banque (déplacé)", start: "20261104T100000", end: "20261104T110000" }),
    );
    server.deleteDirectly(`${home}conge.ics`);
    expect(await pull()).toMatchObject({ created: 0, updated: 1, deleted: 1 });
    const week = await listOccurrences(db.pool, new Date("2026-11-02T00:00:00Z"), new Date("2026-11-09T00:00:00Z"));
    expect(week.map((o) => o.title)).toEqual(["Entraînement", "Rendez-vous banque (déplacé)"]);
  });

  it("applique le contexte d'un calendrier à ses événements", async () => {
    const tiger = (await listCalendars(db.pool)).find((c) => c.displayName === "Tigerstorm")!;
    await updateCalendar(db.pool, tiger.id, { contextId: "tigerstorm" }, "owner");
    const week = await listOccurrences(db.pool, new Date("2026-11-02T00:00:00Z"), new Date("2026-11-03T00:00:00Z"));
    expect(week.find((o) => o.title === "Entraînement")).toMatchObject({ contextId: "tigerstorm", contextLabel: "Tigerstorm" });
  });
});

describe("envoi vers Apple Calendar", () => {
  it("crée un événement dans SYLAS, visible tout de suite, puis l'envoie", async () => {
    const event = await createLocalEvent(
      db.pool,
      { title: "Dentiste", startDate: "2026-11-05", startTime: "16:00", durationMinutes: 30 },
      "owner",
      NOW,
    );
    expect(event).toMatchObject({ syncState: "pending_create", calendarName: "Calendrier" });
    expect((await push()).pushed).toBe(1);
    const href = server.calls.find((c) => c.startsWith("create "))!.slice(7);
    expect(server.object(href)!.ics).toContain("SUMMARY:Dentiste");
    expect((await getCalendarEvent(db.pool, event.id))!.syncState).toBe("synced");
    // La lecture suivante reconnaît l'objet (même ETag) et ne le relit pas.
    server.calls.length = 0;
    expect(await pull()).toMatchObject({ created: 0, updated: 0 });
    expect(server.calls.some((c) => c.startsWith("fetch"))).toBe(false);
  });

  it("fusionne plusieurs changements avant l'envoi", async () => {
    const event = await createLocalEvent(db.pool, { title: "Brouillon", startDate: "2026-11-06", startTime: "09:00" }, "owner", NOW);
    await updateLocalEvent(db.pool, event.id, { title: "Version finale", location: "Bureau" }, "owner", NOW);
    const outbox = await db.pool.query(`SELECT operation FROM calendar_outbox WHERE event_item_id = $1 AND status = 'pending'`, [event.id]);
    expect(outbox.rows).toEqual([{ operation: "create" }]);
    server.calls.length = 0;
    await push();
    expect(server.calls.filter((c) => c.startsWith("create") || c.startsWith("update"))).toHaveLength(1);
    const href = server.calls.find((c) => c.startsWith("create "))!.slice(7);
    expect(server.object(href)!.ics).toContain("SUMMARY:Version finale");

    // Une création jamais envoyée puis supprimée ne laisse aucune trace chez iCloud.
    const ghost = await createLocalEvent(db.pool, { title: "Fantôme", startDate: "2026-11-06", startTime: "11:00" }, "owner", NOW);
    await deleteLocalEvent(db.pool, ghost.id, "owner");
    server.calls.length = 0;
    await push();
    expect(server.calls).toHaveLength(0);
  });

  it("modifie et supprime avec contrôle de version", async () => {
    const event = await createLocalEvent(db.pool, { title: "Séance kiné", startDate: "2026-11-07", startTime: "10:00" }, "owner", NOW);
    await push();
    await updateLocalEvent(db.pool, event.id, { startTime: "11:00", endTime: "12:00" }, "owner", NOW);
    expect((await push()).pushed).toBe(1);
    const href = (await db.pool.query<{ href: string }>(`SELECT href FROM calendar_events WHERE item_id = $1`, [event.id])).rows[0]!.href;
    expect(server.object(href)!.ics).toContain("DTSTART;TZID=Europe/Brussels:20261107T110000");
    await deleteLocalEvent(db.pool, event.id, "owner");
    expect(await getCalendarEvent(db.pool, event.id)).toMatchObject({ syncState: "pending_delete" });
    expect((await push()).pushed).toBe(1);
    expect(server.object(href)).toBeUndefined();
    expect(await getCalendarEvent(db.pool, event.id)).toBeUndefined();
  });

  it("garde la version de l'iPhone en cas de conflit, et prévient Alex", async () => {
    const event = await createLocalEvent(db.pool, { title: "Réunion parents", startDate: "2026-11-09", startTime: "18:00" }, "owner", NOW);
    await push();
    const href = (await db.pool.query<{ href: string }>(`SELECT href FROM calendar_events WHERE item_id = $1`, [event.id])).rows[0]!.href;
    // Pendant ce temps, sur l'iPhone…
    server.putDirectly(
      home,
      href.slice(home.length),
      server.object(href)!.ics.replace("SUMMARY:Réunion parents", "SUMMARY:Réunion parents (salle B)"),
    );
    await updateLocalEvent(db.pool, event.id, { title: "Réunion des parents" }, "owner", NOW);
    expect((await push()).conflict).toBe(1);
    expect((await getCalendarEvent(db.pool, event.id))!).toMatchObject({ title: "Réunion parents (salle B)", syncState: "synced" });
    const notifications = await listNotifications(db.pool, { limit: 5 });
    expect(notifications[0]).toMatchObject({ level: "warning", title: expect.stringContaining("changement non appliqué") });
    expect((await listEvents(db.pool, { itemId: event.id })).some((e) => e.type === "calendar.change_conflicted")).toBe(true);

    // La modification de SYLAS n'est pas perdue : la fiche montre les deux versions.
    const conflict = (await eventConflict(db.pool, event.id))!;
    expect(conflict).toMatchObject({
      operation: "update",
      mine: { title: "Réunion des parents" },
      theirs: { title: "Réunion parents (salle B)" },
    });
    // « Reprendre ma modification » : elle repart, par-dessus la version de l'iPhone, avec le bon ETag.
    await resolveConflict(db.pool, event.id, { conflictId: conflict.id, choice: "mine" }, "owner", NOW);
    expect(await eventConflict(db.pool, event.id)).toBeNull();
    expect((await getCalendarEvent(db.pool, event.id))!).toMatchObject({ title: "Réunion des parents", syncState: "pending_update" });
    expect((await push()).pushed).toBe(1);
    expect(server.object(href)!.ics).toContain("SUMMARY:Réunion des parents");
    await expect(resolveConflict(db.pool, event.id, { conflictId: conflict.id, choice: "theirs" }, "owner")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    // Un second conflit, tranché pour l'iPhone : rien ne part.
    server.putDirectly(
      home,
      href.slice(home.length),
      server.object(href)!.ics.replace("SUMMARY:Réunion des parents", "SUMMARY:Réunion annulée ?"),
    );
    await updateLocalEvent(db.pool, event.id, { location: "École" }, "owner", NOW);
    expect((await push()).conflict).toBe(1);
    const second = (await eventConflict(db.pool, event.id))!;
    expect(second.mine).toMatchObject({ location: "École" });
    await resolveConflict(db.pool, event.id, { conflictId: second.id, choice: "theirs" }, "owner");
    expect(await eventConflict(db.pool, event.id)).toBeNull();
    expect((await getCalendarEvent(db.pool, event.id))!).toMatchObject({ title: "Réunion annulée ?", syncState: "synced" });
    const audits = await listAudit(db.pool, { limit: 10 });
    expect(audits.filter((a) => a.action === "calendar.conflict_resolved").map((a) => a.details)).toEqual([
      { choice: "theirs", operation: "update" },
      { choice: "mine", operation: "update" },
    ]);
  });

  it("reconnaît une écriture passée dont la réponse s'est perdue", async () => {
    server.loseNextResponse = true;
    const event = await createLocalEvent(db.pool, { title: "Coiffeur", startDate: "2026-11-10", startTime: "12:00" }, "owner", NOW);
    expect((await push()).retry).toBe(1);
    // Nouvel essai (le délai d'attente est avancé pour le test) : 412 « existe déjà », même contenu → c'est bon.
    await db.pool.query(`UPDATE calendar_outbox SET next_attempt_at = now() WHERE event_item_id = $1`, [event.id]);
    expect((await push()).pushed).toBe(1);
    expect((await getCalendarEvent(db.pool, event.id))!.syncState).toBe("synced");
  });

  it("réessaie après une panne, puis passe en échec et accepte « Réessayer »", async () => {
    const event = await createLocalEvent(db.pool, { title: "Garage", startDate: "2026-11-11", startTime: "08:00" }, "owner", NOW);
    for (let i = 0; i < 10; i++) {
      server.failWrites = new Error("HTTP 503");
      await db.pool.query(`UPDATE calendar_outbox SET next_attempt_at = now() WHERE event_item_id = $1 AND status = 'pending'`, [event.id]);
      await push();
    }
    const attention = await listOutboxAttention(db.pool);
    const failed = attention.find((e) => e.eventId === event.id)!;
    expect(failed).toMatchObject({ status: "failed", attempts: 10 });
    await retryOutboxEntry(db.pool, failed.id, "owner");
    expect((await push()).pushed).toBe(1);
  });

  it("marque un calendrier en lecture seule si iCloud refuse l'écriture", async () => {
    const shared = server.addCalendar("partage", "Partagé", { readOnly: true });
    server.putDirectly(
      shared,
      "e.ics",
      sampleEvent({ uid: "shared@example.test", summary: "Partagé", start: "20261112T090000", end: "20261112T100000" }),
    );
    await pull();
    const calendar = (await listCalendars(db.pool)).find((c) => c.displayName === "Partagé")!;
    const event = await createLocalEvent(
      db.pool,
      { calendarId: calendar.id, title: "Essai", startDate: "2026-11-12", startTime: "15:00" },
      "owner",
      NOW,
    );
    expect((await push()).conflict).toBe(1);
    expect(await getCalendarEvent(db.pool, event.id)).toBeUndefined();
    expect((await listCalendars(db.pool)).find((c) => c.id === calendar.id)!.writable).toBe(false);
  });
});

describe("tâches et agenda", () => {
  it("glisse une tâche dans un créneau : événement, lien et jour prévu", async () => {
    const task = await createTask(db.pool, { title: "Préparer le budget", estimateMinutes: 90, contextId: "tigerstorm" }, "owner");
    const { event, task: planned } = await planTaskInCalendar(db.pool, task.id, { date: "2026-11-04", time: "14:00" }, "owner");
    // Contexte Tigerstorm → calendrier de ce contexte plutôt que le calendrier par défaut.
    expect(event).toMatchObject({ title: "Préparer le budget", calendarName: "Tigerstorm", syncState: "pending_create" });
    expect(event.end.getTime() - event.start.getTime()).toBe(90 * 60_000);
    expect(planned.plannedOn).toBe("2026-11-04");
    expect((await listLinks(db.pool, task.id)).map((l) => [l.relation, l.item.id])).toContainEqual(["planned_in", event.id]);
    expect((await listTasks(db.pool, { view: "aujourdhui", today: "2026-11-04" })).map((t) => t.id)).toContain(task.id);
  });

  it("remet une tâche au carnet : sans jour, hors de sa période, ses créneaux à venir retirés, les passés gardés", async () => {
    const now = new Date("2026-12-17T10:00:00Z");
    const task = await createTask(db.pool, { title: "Relire le contrat (carnet)" }, "owner");
    const past = await planTaskInCalendar(db.pool, task.id, { date: "2026-12-10", time: "09:00" }, "owner");
    const future = await planTaskInCalendar(db.pool, task.id, { date: "2027-01-12", time: "14:00" }, "owner");
    const block = await createFlowBlock(
      db.pool,
      { label: "Matin calme", weekdays: [1, 2, 3, 4, 5], startTime: "08:00", endTime: "10:00" },
      "owner",
    );
    // Une tâche, un seul endroit (29/12/2026) : rangée dans une période, elle perd déjà son créneau à venir.
    await assignTaskToFlow(db.pool, { taskId: task.id, blockId: block.id, date: "2027-01-12" }, "owner", "2026-12-17");
    expect(await getCalendarEvent(db.pool, future.event.id)).toBeUndefined();
    expect(await getCalendarEvent(db.pool, past.event.id)).toBeDefined();

    expect(await unplanTask(db.pool, task.id, "owner", now)).toMatchObject({ slotsRemoved: 0, task: { plannedOn: null } });
    expect((await db.pool.query(`SELECT 1 FROM flow_tasks WHERE task_item_id = $1`, [task.id])).rowCount).toBe(0);
    // Replacée dans un créneau, puis remise au carnet : le créneau à venir part, le passé reste.
    const again = await planTaskInCalendar(db.pool, task.id, { date: "2027-01-13", time: "14:00" }, "owner");
    expect(await unplanTask(db.pool, task.id, "owner", now)).toMatchObject({ slotsRemoved: 1, task: { plannedOn: null } });
    expect(await getCalendarEvent(db.pool, again.event.id)).toBeUndefined();
    expect(await getCalendarEvent(db.pool, past.event.id)).toBeDefined();
    expect((await listUnscheduledTasks(db.pool, "2026-12-17")).map((t) => t.id)).toContain(task.id);
    // Une IA ne réorganise pas l'agenda seule (ADR 0050).
    expect(getAction("tasks.unplan").agents).toBe("validation");
  });

  it("transforme un événement en tâche : il reste en place et devient son créneau ; une série ou une journée entière refuse", async () => {
    const event = await createLocalEvent(
      db.pool,
      {
        title: "Appeler le plombier (nature)",
        notes: "Fuite sous l'évier",
        startDate: "2027-02-02",
        startTime: "14:00",
        durationMinutes: 30,
      },
      "owner",
    );
    expect(await eventNature(db.pool, event.id)).toEqual({ kind: "event", convertible: true });
    const { task } = await eventToTask(db.pool, event.id, "owner");
    expect(task).toMatchObject({
      title: "Appeler le plombier (nature)",
      notes: "Fuite sous l'évier",
      plannedOn: "2027-02-02",
      estimateMinutes: 30,
    });
    // L'événement n'a pas bougé : même créneau, toujours là, et c'est maintenant le créneau de la tâche.
    const after = (await getCalendarEvent(db.pool, event.id))!;
    expect(after.start.toISOString()).toBe(event.start.toISOString());
    expect(await eventNature(db.pool, event.id)).toEqual({ kind: "task", taskId: task.id });
    await expect(eventToTask(db.pool, event.id, "owner")).rejects.toMatchObject({ code: "CONFLICT" });

    const day = await createLocalEvent(
      db.pool,
      { title: "Congé (nature)", allDay: true, startDate: "2027-02-03", startTime: null },
      "owner",
    );
    expect(await eventNature(db.pool, day.id)).toMatchObject({ kind: "event", convertible: false });
    await expect(eventToTask(db.pool, day.id, "owner")).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("transforme une tâche en événement : son créneau redevient un événement, la tâche est archivée et reste reliée", async () => {
    const task = await createTask(
      db.pool,
      { title: "Préparer le dossier (nature)", notes: "Pièces à joindre", estimateMinutes: 60 },
      "owner",
    );
    const { event: slot } = await planTaskInCalendar(db.pool, task.id, { date: "2027-02-04", time: "10:00" }, "owner");
    const { event, archivedTaskId } = await taskToEvent(db.pool, task.id, null, "owner", new Date("2027-01-01T10:00:00Z"));
    expect(event.id).toBe(slot.id);
    expect(archivedTaskId).toBe(task.id);
    expect(await eventNature(db.pool, event.id)).toEqual({ kind: "event", convertible: true });
    // Jamais supprimée : archivée, et l'événement dit d'où il vient.
    expect((await db.pool.query(`SELECT archived_at IS NOT NULL AS archived FROM items WHERE id = $1`, [task.id])).rows[0]).toEqual({
      archived: true,
    });
    expect((await listLinks(db.pool, event.id)).map((l) => [l.relation, l.item.id])).toContainEqual(["created_from", task.id]);
    // Et l'inverse marche à nouveau : l'événement redevient une tâche (neuve), au même créneau.
    const back = await eventToTask(db.pool, event.id, "owner");
    expect(back.task.id).not.toBe(task.id);
    expect(back.task.plannedOn).toBe("2027-02-04");

    // Sans créneau : un jour et une heure sont demandés, puis l'événement est créé.
    const loose = await createTask(db.pool, { title: "Sans créneau (nature)" }, "owner");
    await expect(taskToEvent(db.pool, loose.id, null, "owner")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    const created = await taskToEvent(db.pool, loose.id, { date: "2027-02-05", time: "09:00", durationMinutes: 45 }, "owner");
    expect(created.event).toMatchObject({ title: "Sans créneau (nature)" });
    expect(created.event.end.getTime() - created.event.start.getTime()).toBe(45 * 60_000);

    // Une tâche répétée ou avec des sous-tâches ouvertes ne se transforme pas : rien ne serait perdu en route.
    const parent = await createTask(db.pool, { title: "Parent (nature)" }, "owner");
    await createTask(db.pool, { title: "Enfant (nature)", parentTaskId: parent.id }, "owner");
    await expect(taskToEvent(db.pool, parent.id, { date: "2027-02-06", time: "09:00" }, "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("crée les tâches de préparation d'un match à venir", async () => {
    server.putDirectly(
      club,
      "match.ics",
      sampleEvent({ uid: "match@example.test", summary: "Match vs Équipe B", start: "20261108T140000", end: "20261108T160000" }),
    );
    await pull();
    const created = await prepareUpcomingEvents(db.pool, NOW);
    expect(created).toBe(3);
    expect(await prepareUpcomingEvents(db.pool, NOW)).toBe(0);
    const match = (await listOccurrences(db.pool, new Date("2026-11-08T00:00:00Z"), new Date("2026-11-09T00:00:00Z"))).find((o) =>
      o.title.startsWith("Match"),
    )!;
    const links = await listLinks(db.pool, match.eventId);
    expect(links.filter((l) => l.relation === "prepares")).toHaveLength(2);
  });
});

describe("connecteurs", () => {
  it("synchronise et envoie par le runner, sous le même verrou, et compte ce qui a changé", async () => {
    const definition = icloudCalDavConnector(async () => server);
    await push();
    server.putDirectly(
      home,
      "nouveau.ics",
      sampleEvent({ uid: "n@example.test", summary: "Nouveau", start: "20261113T090000", end: "20261113T100000" }),
    );
    const outcome = await runConnectorSync(db.pool, keyring, (await getConnector(db.pool, "icloud"))!, definition, logger, "manual");
    expect(outcome).toMatchObject({ status: "ok", created: 1 });
    await createLocalEvent(db.pool, { title: "Via le runner", startDate: "2026-11-14", startTime: "10:00" }, "owner", NOW);
    expect(await runConnectorPush(db.pool, keyring, (await getConnector(db.pool, "icloud"))!, definition, logger)).toMatchObject({
      status: "ok",
      pushed: 1,
    });
  });

  it("passe « à réautoriser » si iCloud refuse les identifiants", async () => {
    server.rejectCredentials = true;
    try {
      const definition = icloudCalDavConnector(async () => server);
      const outcome = await runConnectorSync(db.pool, keyring, (await getConnector(db.pool, "icloud"))!, definition, logger, "manual");
      expect(outcome.status).toBe("error");
      expect((await getConnector(db.pool, "icloud"))!.status).toBe("needs_auth");
      await expect(
        connectICloud(db.pool, keyring, { username: "alex@example.test", password: "faux-mot-de-passe" }, "owner", {}, async () => server),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    } finally {
      server.rejectCredentials = false;
    }
  });

  describe("flux Powerchair Manager", () => {
    let http: Server;
    let feedUrl: string;
    let feed = "";
    let version = 0;
    let requests = 0;
    const setFeed = (text: string) => {
      feed = text;
      version++;
    };
    beforeAll(async () => {
      http = createServer((request, response) => {
        requests++;
        if (!request.url?.startsWith("/api/calendar/feed/jeton-secret")) {
          response.writeHead(404).end();
          return;
        }
        if (request.headers["if-none-match"] === `"v${version}"`) {
          response.writeHead(304).end();
          return;
        }
        response.writeHead(200, { "content-type": "text/calendar; charset=utf-8", etag: `"v${version}"` }).end(feed);
      });
      await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
      feedUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}/api/calendar/feed/jeton-secret`;
    });
    afterAll(() => new Promise<void>((resolve) => http.close(() => resolve())));

    const pcmFeed = (status: string) =>
      [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Powerchair Football Manager//Calendar//FR",
        "BEGIN:VEVENT",
        "UID:m42@pfm",
        "DTSTAMP:20261101T080000Z",
        "DTSTART:20261115T130000Z",
        "DTEND:20261115T150000Z",
        `STATUS:${status}`,
        "SUMMARY:Match vs Équipe C",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n");

    it("vérifie le lien, importe le flux en lecture seule avec le contexte Tigerstorm, et suit les annulations", async () => {
      setFeed(pcmFeed("CONFIRMED"));
      await expect(
        connectPcmFeed(db.pool, keyring, { feedUrl: feedUrl.replace("jeton-secret", "mauvais") }, "owner"),
      ).rejects.toMatchObject({
        code: "INVALID_INPUT",
      });
      expect(await connectPcmFeed(db.pool, keyring, { feedUrl }, "owner")).toEqual({ events: 1 });
      const run = async () => runConnectorSync(db.pool, keyring, (await getConnector(db.pool, "pcm"))!, pcmCalendar, logger, "manual");
      expect(await run()).toMatchObject({ status: "ok", created: 1 });
      const calendar = (await listCalendars(db.pool, { connectorId: "pcm" }))[0]!;
      expect(calendar).toMatchObject({ writable: false, contextId: "tigerstorm", displayName: "Parasport Manager" });

      // Rien de neuf : le serveur répond 304 grâce à l'ETag mémorisé dans le curseur.
      expect(await run()).toMatchObject({ status: "ok", created: 0, updated: 0 });

      setFeed(pcmFeed("CANCELLED"));
      expect(await run()).toMatchObject({ status: "ok", updated: 1 });
      const occurrence = (await listOccurrences(db.pool, new Date("2026-11-15T00:00:00Z"), new Date("2026-11-16T00:00:00Z")))[0]!;
      expect(occurrence).toMatchObject({ status: "cancelled", contextId: "tigerstorm" });
      // Un match annulé ne reçoit pas de tâches de préparation.
      expect(await prepareUpcomingEvents(db.pool, new Date("2026-11-10T08:00:00Z"))).toBe(0);
      await expect(updateLocalEvent(db.pool, occurrence.eventId, { title: "x" }, "owner")).rejects.toMatchObject({ code: "FORBIDDEN" });
      // Le jeton du flux n'apparaît nulle part en clair.
      const stored = await db.pool.query(`SELECT config::text, secrets_encrypted FROM connectors WHERE id = 'pcm'`);
      expect(JSON.stringify(stored.rows)).not.toContain("jeton-secret");
      expect(requests).toBeGreaterThan(0);
    });
  });
});

describe("tâche liée", () => {
  it("garde la tâche planifiée même si son événement disparaît chez iCloud", async () => {
    const task = await createTask(db.pool, { title: "Écrire le rapport" }, "owner");
    const { event } = await planTaskInCalendar(db.pool, task.id, { date: "2026-11-16", time: "09:00" }, "owner");
    await push();
    const href = (await db.pool.query<{ href: string }>(`SELECT href FROM calendar_events WHERE item_id = $1`, [event.id])).rows[0]!.href;
    server.deleteDirectly(href);
    await pull();
    expect(await getCalendarEvent(db.pool, event.id)).toBeUndefined();
    expect(await getTask(db.pool, task.id)).toMatchObject({ plannedOn: "2026-11-16" });
    expect((await listLinks(db.pool, task.id)).find((l) => l.relation === "planned_in")!.item.archived).toBe(true);
  });
});

describe("supprimer dans une série", () => {
  const atelier = () =>
    db.pool.query<{ item_id: string; href: string }>(`SELECT item_id, href FROM calendar_events WHERE uid = 'atelier@example.test'`);
  const dates = async (id: string) =>
    (
      await db.pool.query<{ starts_at: Date }>(`SELECT starts_at FROM calendar_occurrences WHERE event_item_id = $1 ORDER BY starts_at`, [
        id,
      ])
    ).rows.map((r) => r.starts_at.toISOString());

  it("une date seule, puis cette date et les suivantes, envoyées à iCloud ; la première date emporte la série", async () => {
    server.putDirectly(
      home,
      "atelier.ics",
      sampleEvent({
        uid: "atelier@example.test",
        summary: "Atelier",
        start: "20261102T180000",
        end: "20261102T193000",
        rrule: "FREQ=WEEKLY;BYDAY=MO;COUNT=6",
      }),
    );
    await pull();
    const { item_id: id, href } = (await atelier()).rows[0]!;
    expect(await dates(id)).toHaveLength(6);

    expect(await deleteOccurrence(db.pool, id, { occurrence: "2026-11-16T17:00:00.000Z", scope: "this" }, "owner")).toEqual({
      deleted: "occurrence",
    });
    expect(await dates(id)).not.toContain("2026-11-16T17:00:00.000Z");
    expect(await dates(id)).toHaveLength(5);
    expect((await getCalendarEvent(db.pool, id))!.syncState).toBe("pending_update");
    await push();
    expect(server.object(href)!.ics).toMatch(/EXDATE;TZID=Europe\/Brussels:20261116T180000/);

    await deleteOccurrence(db.pool, id, { occurrence: "2026-11-30T17:00:00.000Z", scope: "following" }, "owner");
    expect(await dates(id)).toEqual(["2026-11-02T17:00:00.000Z", "2026-11-09T17:00:00.000Z", "2026-11-23T17:00:00.000Z"]);
    await push();
    expect(server.object(href)!.ics).toMatch(/UNTIL=20261130T165959Z/);
    // Relu depuis iCloud, la série dit la même chose.
    await pull();
    expect(await dates(id)).toHaveLength(3);

    // Une date qui n'est pas dans la série est refusée ; un événement simple aussi.
    await expect(deleteOccurrence(db.pool, id, { occurrence: "2026-11-03T17:00:00.000Z", scope: "this" }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    const rdv = (await db.pool.query<{ item_id: string }>(`SELECT item_id FROM calendar_events WHERE uid = 'rdv@example.test'`)).rows[0];
    if (rdv)
      await expect(
        deleteOccurrence(db.pool, rdv.item_id, { occurrence: "2026-11-04T09:00:00.000Z", scope: "this" }, "owner"),
      ).rejects.toMatchObject({
        code: "INVALID_INPUT",
      });

    expect(await deleteOccurrence(db.pool, id, { occurrence: "2026-11-02T17:00:00.000Z", scope: "following" }, "owner")).toEqual({
      deleted: "series",
    });
    expect((await getCalendarEvent(db.pool, id))!.syncState).toBe("pending_delete");
    await push();
    expect(server.object(href)).toBeUndefined();
    const events = await listEvents(db.pool, { type: "item.updated" });
    expect(events.some((e) => e.item_id === id && JSON.stringify(e.payload) === JSON.stringify({ fields: ["recurrence"] }))).toBe(true);
  });
});
