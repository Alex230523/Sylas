import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPerson, updatePerson } from "@/domains/crm/people";
import { addInteractionNote } from "@/domains/crm/interactions";
import { filterActivity, personActivity } from "@/domains/crm/activity";
import { encounterDraft, nearbyEncounters, recordEncounter, removeFromEncounter, updateEncounter } from "@/domains/crm/encounters";
import { lastConfirmedEncounter, setParticipation } from "@/domains/calendar/participants";
import { searchDirectory } from "@/domains/crm/directory";
import { createItem } from "@/lib/items/items";
import { linkItems } from "@/lib/items/links";
import { runAction } from "@/actions/run";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * L'activité d'une personne et « Je l'ai croisé » (Communication V7, étape 06B, C6), contre une vraie base et des
 * données fictives : échange et rencontre séparés, rendez-vous prévu et changement de fiche qui n'en sont pas,
 * doublons d'un même événement regroupés, date du fait et date de saisie, date approximative, rencontre commune
 * corrigée une fois, rencontre proche à rejoindre, projet existant seulement, lecture de l'agenda sans rien marquer lu.
 */
let db: TestDatabase;
let calendar = "";
const agent = { kind: "agent", agentId: "assistant" } as const;
const person = async (givenName: string, email?: string) =>
  (
    await createPerson(
      db.pool,
      { givenName, familyName: "Fictive", inICloud: false, ...(email ? { emails: [{ label: "perso", value: email }] } : {}) },
      "owner",
    )
  ).id;

async function event(title: string, start: Date, attendees: string[] = [], location: string | null = null) {
  const item = await createItem(db.pool, { kind: "event", title }, "owner");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    `UID:${item.id}`,
    "DTSTAMP:20260101T000000Z",
    ...attendees.map((a) => `ATTENDEE;PARTSTAT=ACCEPTED:mailto:${a}`),
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const end = new Date(start.getTime() + 3_600_000);
  await db.pool.query(
    `INSERT INTO calendar_events (item_id, calendar_id, href, uid, ics, starts_at, ends_at, location, recurring)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false)`,
    [item.id, calendar, `/fictif/${item.id}.ics`, item.id, ics, start, end, location],
  );
  await db.pool.query("INSERT INTO calendar_occurrences (event_item_id, starts_at, ends_at, all_day) VALUES ($1, $2, $3, false)", [
    item.id,
    start,
    end,
  ]);
  return item.id;
}

beforeAll(async () => {
  db = await createTestDatabase("contacts_activite");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('cal-fictif', 'icloud-caldav', 'Agenda fictif', true, '{}') ON CONFLICT DO NOTHING`,
  );
  calendar = (
    await db.pool.query<{ id: string }>(
      `INSERT INTO calendars (connector_id, remote_url, display_name) VALUES ('cal-fictif', 'https://cal.example.test/fictif/', 'Fictif') RETURNING id`,
    )
  ).rows[0]!.id;
  await db.pool.query(
    `INSERT INTO contexts (id, label, color) VALUES ('tournoi-fictif', 'Tournoi fictif', '#336699') ON CONFLICT DO NOTHING`,
  );
});
afterAll(async () => {
  await db?.drop();
});

describe("Activité d'une personne (C6)", () => {
  it("sans rencontre : « Aucune rencontre confirmée » ; un rendez-vous prévu et un numéro changé ne sont pas des échanges", async () => {
    const ana = await person("Ana", "ana-act@example.test");
    await updatePerson(db.pool, ana, { phones: [{ label: "mobile", value: "+32 470 00 00 00" }] }, "owner");
    const now = new Date(Date.now() + 1000);
    await addInteractionNote(
      db.pool,
      ana,
      { kind: "meeting", occurredAt: new Date(now.getTime() + 3 * 86_400_000), note: "Rendez-vous à venir" },
      "owner",
    );
    const activity = await personActivity(db.pool, ana, now);
    expect(activity.lastEncounter).toBeNull();
    expect(activity.lastExchange).toBeNull();
    expect(activity.upcoming.map((f) => f.action)).toEqual(["Rendez-vous noté"]);
    expect(activity.facts.map((f) => f.action).sort()).toEqual(["Fiche créée", "Fiche modifiée"]);
    expect(activity.facts.find((f) => f.action === "Fiche modifiée")!.detail).toBe("téléphones");
    await addInteractionNote(
      db.pool,
      ana,
      { kind: "call", occurredAt: new Date(now.getTime() - 3_600_000), note: "Appel fictif" },
      "owner",
    );
    expect((await personActivity(db.pool, ana, now)).lastExchange).toMatchObject({ action: "Appel noté", exchange: true });
  });

  it("« Je l'ai croisé » : date du fait et de saisie, date approximative, motif écrit, projet existant seulement", async () => {
    const ben = await person("Ben");
    const yesterday = new Date(Date.now() - 86_400_000);
    await expect(
      recordEncounter(db.pool, { personIds: [ben], occurredAt: yesterday.toISOString(), contextId: "amis" }, "owner"),
    ).rejects.toThrow(/projet/);
    const encounter = await recordEncounter(
      db.pool,
      {
        personIds: [ben],
        occurredAt: yesterday.toISOString(),
        approximate: true,
        place: "Gare fictive",
        reason: "Tournoi",
        contextId: "tournoi-fictif",
        note: "Note privée fictive",
      },
      "owner",
    );
    const activity = await personActivity(db.pool, ben);
    expect(activity.lastEncounter).toMatchObject({
      kind: "encounter",
      approximate: true,
      place: "Gare fictive",
      detail: "Tournoi",
      contextId: "tournoi-fictif",
      encounterId: encounter.id,
    });
    expect(activity.lastEncounter!.recordedAt).not.toBeNull();
    // La note privée n'apparaît pas dans la chronologie ; aucune file vers iCloud.
    expect(JSON.stringify(activity.facts)).not.toContain("Note privée");
    expect((await db.pool.query("SELECT count(*)::int AS n FROM crm_contact_outbox")).rows[0].n).toBe(0);
    expect(filterActivity(activity.facts, { type: "rencontres" })).toHaveLength(1);
    expect(filterActivity(activity.facts, { contextId: "autre" })).toHaveLength(0);
    // L'annuaire trie aussi par cette rencontre.
    const found = (await searchDirectory(db.pool, { q: "Ben", limit: 10 })).people.find((p) => p.id === ben)!;
    expect(found.lastMetAt).toEqual(yesterday);
    await expect(
      runAction(db.pool, agent, "crm.encounter.record", { personIds: [ben], occurredAt: yesterday.toISOString() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("une rencontre proche est à rejoindre ; le compte rendu commun se corrige une fois pour toutes ses personnes", async () => {
    const cleo = await person("Cléo");
    const dan = await person("Dan");
    const at = new Date(Date.now() - 5 * 3_600_000);
    const first = await recordEncounter(db.pool, { personIds: [cleo], occurredAt: at.toISOString(), place: "Café fictif" }, "owner");
    const near = await nearbyEncounters(db.pool, new Date(at.getTime() + 2 * 3_600_000));
    expect(near.map((e) => e.id)).toContain(first.id);
    const joined = await recordEncounter(db.pool, { personIds: [dan], occurredAt: at.toISOString(), joinEncounterId: first.id }, "owner");
    expect(joined.id).toBe(first.id);
    expect(joined.people.map((p) => p.name).sort()).toEqual(["Cléo Fictive", "Dan Fictive"]);
    await updateEncounter(db.pool, { id: first.id, place: "Brasserie fictive" }, "owner");
    for (const who of [cleo, dan]) expect((await personActivity(db.pool, who)).lastEncounter!.place).toBe("Brasserie fictive");
    expect((await personActivity(db.pool, cleo)).lastEncounter!.action).toBe("Rencontre (avec 1 autre)");
    expect(await removeFromEncounter(db.pool, { id: first.id, personId: dan }, "owner")).toEqual({ deleted: false });
    expect((await personActivity(db.pool, dan)).lastEncounter).toBeNull();
    expect(await removeFromEncounter(db.pool, { id: first.id, personId: cleo }, "owner")).toEqual({ deleted: true });
  });

  it("depuis l'agenda : la rencontre confirme la présence sur place, et l'événement n'est raconté qu'une fois", async () => {
    const eli = await person("Eli", "eli-act@example.test");
    const fae = await person("Fae", "fae-act@example.test");
    const start = new Date(Date.now() - 3 * 3_600_000);
    start.setUTCSeconds(0, 0);
    const id = await event("Atelier fictif", start, ["eli-act@example.test", "fae-act@example.test"], "Salle fictive");
    // L'historique automatique a rangé le rendez-vous comme un échange « invitée ».
    await db.pool.query(`INSERT INTO crm_interactions (person_item_id, occurred_at, kind, source_item_id) VALUES ($1, $2, 'meeting', $3)`, [
      eli,
      start,
      id,
    ]);

    // Lecture de la rencontre : le rendez-vous, son lieu, l'autre invitée à cocher ; rien d'écrit.
    const draft = await encounterDraft(db.pool, eli);
    expect(draft.candidates).toHaveLength(1);
    expect(draft.candidates[0]).toMatchObject({ eventId: id, location: "Salle fictive", title: "Atelier fictif" });
    expect(draft.candidates[0]!.others.map((o) => o.id)).toEqual([fae]);
    expect((await db.pool.query("SELECT count(*)::int AS n FROM calendar_participants WHERE event_item_id = $1", [id])).rows[0].n).toBe(0);

    await recordEncounter(
      db.pool,
      { personIds: [eli], occurredAt: start.toISOString(), eventId: id, occurrenceStart: start.toISOString(), source: "agenda" },
      "owner",
    );
    expect(await lastConfirmedEncounter(db.pool, eli, new Date(Date.now() + 1000))).toMatchObject({ eventId: id });
    // Fae n'a pas été cochée : rien pour elle.
    expect(await lastConfirmedEncounter(db.pool, fae, new Date(Date.now() + 1000))).toBeNull();
    const activity = await personActivity(db.pool, eli);
    const aroundEvent = activity.facts.filter((f) => f.href === `/agenda/evenements/${id}`);
    expect(aroundEvent).toHaveLength(1);
    expect(aroundEvent[0]).toMatchObject({ kind: "encounter", detail: "Atelier fictif" });

    // Une présence à distance (appel vidéo) est un échange, pas une rencontre.
    await setParticipation(db.pool, { eventId: id, occurrenceStart: start.toISOString(), personId: fae, presence: "remote" }, "owner");
    const remote = await personActivity(db.pool, fae);
    expect(remote.lastEncounter).toBeNull();
    expect(remote.lastExchange).toMatchObject({ action: "Présence à distance" });
  });

  it("une source archivée garde son fait, sans lien ; une tâche reliée apparaît sans être un échange", async () => {
    const gus = await person("Gus");
    const mail = await createItem(db.pool, { kind: "note", title: "Source fictive" }, "owner");
    await db.pool.query(
      `INSERT INTO crm_interactions (person_item_id, occurred_at, kind, source_item_id) VALUES ($1, now() - interval '1 day', 'mail_received', $2)`,
      [gus, mail.id],
    );
    await db.pool.query(`UPDATE items SET archived_at = now() WHERE id = $1`, [mail.id]);
    const task = await createItem(db.pool, { kind: "task", title: "Tâche fictive" }, "owner");
    await linkItems(db.pool, { fromItemId: task.id, toItemId: gus }, "owner");
    const activity = await personActivity(db.pool, gus);
    expect(activity.facts.find((f) => f.kind === "mail")).toMatchObject({ href: null, source: "Source archivée", exchange: true });
    expect(activity.facts.find((f) => f.kind === "task")).toMatchObject({ detail: "Tâche fictive", exchange: false });
    expect(activity.lastExchange!.kind).toBe("mail");
  });
});
