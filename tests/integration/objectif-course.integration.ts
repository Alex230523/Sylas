import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTransaction } from "@/lib/db";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createItem } from "@/lib/items/items";
import { addDays, localDate } from "@/lib/time";
import type { ActionName } from "@/actions/registry";
import { runAction } from "@/actions/run";
import { connectICloud } from "@/connectors/calendar-accounts";
import { deleteLocalEvent, updateLocalEvent } from "@/domains/calendar/events";
import { pullCalendars } from "@/domains/calendar/sync";
import { linkedGoalMails, mailSearchTerm, raceEventOf, suggestedGoalMails } from "@/domains/sport/goal-links";
import { getGoal } from "@/domains/sport/goals";
import { getSportSettings } from "@/domains/sport/plan";
import { FakeCalendarServer } from "../support/fake-calendar";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Objectif de course relié au reste (29/12/2026) : son jour dans l'agenda, dans les deux sens, et les mails de
 * l'épreuve proposés puis reliés. Données FICTIVES, dates relatives au jour du test.
 */
let db: TestDatabase;
let server: FakeCalendarServer;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const owner = { kind: "owner" } as const;
// Les entrées sont vérifiées par le schéma de chaque action : le test passe volontairement des formes variées.
const act = (name: ActionName, input: unknown) => runAction(db.pool, owner, name, input as never);

let n = 0;
async function mail(subject: string, folder = "inbox"): Promise<string> {
  const key = `m${++n}`;
  const item = await createItem(db.pool, { kind: "mail", title: subject, source: "mail-a", externalId: key }, "connector:mail-a");
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, subject, received_at)
     VALUES ($1, 'mail-a', $2, $3, 'Organisation', 'organisation@course.example.test', $4, now() - make_interval(hours => $5))`,
    [item.id, key, folder, subject, n],
  );
  return item.id;
}

beforeAll(async () => {
  db = await createTestDatabase("objectif_course");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mail-a', 'gmail', 'Gmail fictif', true, '{"address":"alex@example.test"}')`,
  );
});

afterAll(async () => {
  await db?.drop();
});

describe("le jour de la course dans l'agenda", () => {
  let goalId: string;

  it("sans calendrier modifiable, l'objectif se crée quand même, sans rendez-vous", async () => {
    const result = (await act("sport.goal.create", {
      kind: "race",
      title: "10 km de Fictiville",
      sport: "running",
      raceOn: addDays(today, 26),
      distanceKm: 10,
      targetSeconds: 3120,
    })) as { id: string; inAgenda: boolean };
    expect(result.inAgenda).toBe(false);
    goalId = result.id;
    expect((await getGoal(db.pool, goalId, today))!.raceTargetSeconds).toBe(3120);
    await expect(act("sport.goal.agenda", { id: goalId, mode: "show" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });

  it("avec un calendrier : une journée entière, une seule fois, au nom de la course", async () => {
    server = new FakeCalendarServer();
    server.addCalendar("home", "Calendrier");
    await connectICloud(
      db.pool,
      keyring,
      { username: "alex@example.test", password: "abcd-efgh-ijkl-mnop" },
      "owner",
      {},
      async () => server,
    );
    await withTransaction(db.pool, (client) => pullCalendars(client, "icloud", server, { actor: "connector:icloud" }));
    await act("sport.goal.agenda", { id: goalId, mode: "show" });
    await act("sport.goal.agenda", { id: goalId, mode: "show" });
    const event = (await raceEventOf(db.pool, goalId))!;
    expect(event).toMatchObject({ title: "10 km de Fictiville", date: addDays(today, 26) });
    const rows = await db.pool.query(
      `SELECT e.all_day FROM item_links l JOIN calendar_events e ON e.item_id = l.to_item_id WHERE l.from_item_id = $1 AND l.relation = 'planned_in'`,
      [goalId],
    );
    expect(rows.rows).toEqual([{ all_day: true }]);
  });

  it("le jour ou le nom changé sur l'objectif : le rendez-vous suit", async () => {
    await act("sport.goal.update", { id: goalId, raceOn: addDays(today, 33), title: "10 km de Fictiville (reporté)" });
    expect(await raceEventOf(db.pool, goalId)).toMatchObject({ title: "10 km de Fictiville (reporté)", date: addDays(today, 33) });
  });

  it("le rendez-vous déplacé dans l'agenda de SYLAS : l'objectif suit tout de suite", async () => {
    const event = (await raceEventOf(db.pool, goalId))!;
    await act("calendar.event.update", { id: event.id, patch: { allDay: true, startDate: addDays(today, 40) } });
    expect((await getGoal(db.pool, goalId, today))!.raceOn).toBe(addDays(today, 40));
  });

  it("déplacé ailleurs (iPhone) : rien ne bouge seul, « prendre le jour de l'agenda » l'applique", async () => {
    const event = (await raceEventOf(db.pool, goalId))!;
    await updateLocalEvent(db.pool, event.id, { allDay: true, startDate: addDays(today, 47) }, "owner");
    expect((await getGoal(db.pool, goalId, today))!.raceOn).toBe(addDays(today, 40));
    await act("sport.goal.agenda", { id: goalId, mode: "follow" });
    expect((await getGoal(db.pool, goalId, today))!.raceOn).toBe(addDays(today, 47));
  });

  it("le rendez-vous supprimé dans l'agenda : l'objectif reste, et se remet d'un geste", async () => {
    const event = (await raceEventOf(db.pool, goalId))!;
    await deleteLocalEvent(db.pool, event.id, "owner");
    expect(await raceEventOf(db.pool, goalId)).toBeNull();
    expect(await getGoal(db.pool, goalId, today)).toBeTruthy();
    await act("sport.goal.agenda", { id: goalId, mode: "show" });
    expect((await raceEventOf(db.pool, goalId))!.date).toBe(addDays(today, 47));
  });

  it("l'objectif retiré : son rendez-vous aussi", async () => {
    const event = (await raceEventOf(db.pool, goalId))!;
    await act("sport.goal.remove", { id: goalId });
    const left = await db.pool.query(
      `SELECT 1 FROM calendar_events e JOIN items i ON i.id = e.item_id WHERE e.item_id = $1 AND i.archived_at IS NULL AND e.sync_state <> 'pending_delete'`,
      [event.id],
    );
    expect(left.rowCount).toBe(0);
  });

  it("créé avec « agenda: false » : pas de rendez-vous ; un objectif de volume n'en a jamais", async () => {
    const race = (await act("sport.goal.create", {
      kind: "race",
      title: "Trail fictif",
      sport: "running",
      raceOn: addDays(today, 60),
      distanceKm: 15,
      agenda: false,
    })) as { id: string; inAgenda: boolean };
    expect(race.inAgenda).toBe(false);
    expect(await raceEventOf(db.pool, race.id)).toBeNull();
    const volume = (await act("sport.goal.create", {
      kind: "volume",
      title: "100 km fictifs",
      sport: "running",
      metric: "distance",
      target: 100,
      startsOn: today,
      endsOn: addDays(today, 90),
    })) as { id: string; inAgenda: boolean };
    expect(volume.inAgenda).toBe(false);
    await expect(act("sport.goal.agenda", { id: volume.id, mode: "show" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    // Renommer un objectif de volume ne cherche pas de rendez-vous.
    await act("sport.goal.update", { id: volume.id, title: "120 km fictifs" });
  });
});

describe("les mails de l'épreuve", () => {
  it("proposés par le nom de la course, reliés, détachés ; ni spam ni corbeille", async () => {
    const { id } = (await act("sport.goal.create", {
      kind: "race",
      title: "Semi de Fictiville",
      sport: "running",
      raceOn: addDays(today, 80),
      distanceKm: 21.1,
      agenda: false,
    })) as { id: string };
    const inscription = await mail("Confirmation d'inscription — Semi de Fictiville");
    const dossard = await mail("SEMI DE FICTIVILLE : retrait des dossards");
    await mail("Semi de Fictiville : gagnez un voyage", "spam");
    const other = await mail("Reçu de paiement n° 100 % fictif");
    const term = mailSearchTerm({ title: "Semi de Fictiville", eventName: null });
    expect((await suggestedGoalMails(db.pool, id, term)).map((m) => m.id).sort()).toEqual([inscription, dossard].sort());

    await act("sport.goal.mail", { id, mailId: inscription });
    await act("sport.goal.mail", { id, mailId: inscription });
    const linked = await linkedGoalMails(db.pool, id);
    expect(linked.map((m) => m.id)).toEqual([inscription]);
    expect((await suggestedGoalMails(db.pool, id, term)).map((m) => m.id)).toEqual([dossard]);

    // « Relier un autre mail » : d'autres mots ; « % » et « _ » sont des caractères comme les autres.
    expect((await suggestedGoalMails(db.pool, id, "100 %")).map((m) => m.id)).toEqual([other]);
    expect(await suggestedGoalMails(db.pool, id, "_")).toHaveLength(0);

    await act("sport.goal.mail", { id, linkId: linked[0]!.linkId });
    expect(await linkedGoalMails(db.pool, id)).toHaveLength(0);
    await expect(act("sport.goal.mail", { id, linkId: linked[0]!.linkId })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mailSearchTerm({ title: "5 k", eventName: null })).toBeNull();
  });
});

describe("allure par km ou temps total", () => {
  it("l'allure par défaut ; le choix s'enregistre sans toucher aux autres réglages", async () => {
    expect((await getSportSettings(db.pool)).timeDisplay).toBe("pace");
    await act("sport.settings.update", { timeDisplay: "total" });
    const settings = await getSportSettings(db.pool);
    expect(settings).toMatchObject({ timeDisplay: "total", readinessEnabled: true });
  });
});
