import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTransaction } from "@/lib/db";
import { createItem } from "@/lib/items/items";
import { setModuleEnabled } from "@/lib/modules/settings";
import { localDate } from "@/lib/time";
import { syncCalendarList } from "@/domains/calendar/calendars";
import { createLocalEvent } from "@/domains/calendar/events";
import { readFiche } from "@/domains/cockpit/fiches";
import { upsertParcelFromMail } from "@/domains/mail/parcels";
import { createTask } from "@/domains/tasks/tasks";
import { parseFicheRef } from "@/lib/fiche";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Les fenêtres d'Aujourd'hui (plan unique 18) contre une vraie base : chaque
 * adaptateur relit son module, une date de série a ses heures, un module coupé
 * ferme sa fiche, un élément disparu est introuvable. Données fictives.
 */
let db: TestDatabase;
const today = localDate();
const ref = (value: string) => parseFicheRef(value)!;

beforeAll(async () => {
  db = await createTestDatabase("fiches");
  await withTransaction(db.pool, async (client) => {
    await client.query(
      `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('essai', 'demo-calendar', 'Agenda d''essai', false, '{}'),
                                                                          ('mail-perso', 'gmail', 'Gmail perso', true, '{"address":"alex@example.test","provider":"google"}')`,
    );
    await syncCalendarList(
      client,
      "essai",
      [{ url: "https://calendrier.example.test/essai/", displayName: "Essai", color: null, ctag: null }],
      { writable: true, actor: "system" },
    );
  });
});

afterAll(async () => {
  await db?.drop();
});

describe("fenêtres d'Aujourd'hui", () => {
  it("relit un rendez-vous, une date précise, une visio, et rien de deviné", async () => {
    const event = await createLocalEvent(
      db.pool,
      { title: "Réunion (essai 18)", startDate: today, startTime: "09:30", endTime: "10:15", location: "https://visio.example.test/club" },
      "owner",
    );
    const fiche = await readFiche(db.pool, ref(`evenement:${event.id}`), today);
    expect(fiche).toMatchObject({
      tag: "Visio",
      title: "Réunion (essai 18)",
      when: "Aujourd'hui, 09:30 – 10:15",
      primary: { kind: "link", label: "Ouvrir le rendez-vous", href: `/agenda/evenements/${event.id}` },
      secondary: { kind: "link", label: "Rejoindre la visio", href: "https://visio.example.test/club", external: true },
    });
    expect(fiche.facts).toContainEqual({ label: "Lien", value: "https://visio.example.test/club" });
    expect(fiche.links[0]).toMatchObject({ kind: "Agenda", href: `/agenda?semaine=${today}` });
    // Une date d'une série : ses heures à elle ; une date inventée n'ouvre rien.
    const dated = await readFiche(db.pool, ref(`evenement:${event.id}@${event.start.toISOString()}`), today);
    expect(dated.primary).toMatchObject({ href: `/agenda/evenements/${event.id}?occurrence=${event.start.toISOString()}` });
    await expect(readFiche(db.pool, ref(`evenement:${event.id}@2001-01-01T00:00:00.000Z`), today)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("relit une tâche : faite d'ici, ou en concentration ; une tâche finie n'a plus d'action", async () => {
    const task = await createTask(db.pool, { title: "Relire (essai 18)", dueOn: today, dueTime: "14:30", estimateMinutes: 30 }, "owner");
    const fiche = await readFiche(db.pool, ref(`tache:${task.id}`), today);
    expect(fiche).toMatchObject({
      tag: "Tâche",
      when: "Aujourd'hui, 14:30",
      primary: { kind: "call", label: "Marquer faite", path: `/api/tasks/${task.id}`, method: "PATCH", body: { status: "done" } },
      secondary: { kind: "link", label: "En concentration", href: `/concentration?tache=${task.id}` },
    });
    expect(fiche.facts).toContainEqual({ label: "Durée prévue", value: "30 min" });
    await db.pool.query(`UPDATE tasks SET status = 'done', completed_at = now() WHERE item_id = $1`, [task.id]);
    expect(await readFiche(db.pool, ref(`tache:${task.id}`), today)).toMatchObject({ primary: null, secondary: null });
  });

  it("relit un mail et un colis, avec ou sans suivi", async () => {
    const mail = await createItem(
      db.pool,
      { kind: "mail", title: "Feuille de match (essai 18)", source: "mail-perso", externalId: "f18" },
      "connector:mail-perso",
    );
    await db.pool.query(
      `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, subject, body_text, attachments, received_at)
       VALUES ($1, 'mail-perso', 'f18', 'f18', 'inbox', 'Camille Exemple', 'camille@example.test', 'Feuille de match (essai 18)', 'Bonjour', '[]', now())`,
      [mail.id],
    );
    await db.pool.query(
      `INSERT INTO mail_triage (item_id, status, type, urgency, method, summary, due_on, needs_reply) VALUES ($1, 'done', 'action', 3, 'ai', 'Signer et renvoyer', $2, true)`,
      [mail.id, today],
    );
    const fiche = await readFiche(db.pool, ref(`mail:${mail.id}`), today);
    expect(fiche).toMatchObject({
      tag: "Échéance",
      primary: { href: `/mails/${mail.id}` },
      secondary: { label: "Répondre", href: `/mails/${mail.id}#reponse` },
    });
    expect(fiche.when).toMatch(/^Camille Exemple · reçu aujourd'hui à \d{2}:\d{2}$/);
    expect(fiche.facts).toContainEqual({ label: "En résumé", value: "Signer et renvoyer" });

    const parcel = await withTransaction(db.pool, (client) =>
      upsertParcelFromMail(
        client,
        {
          merchant: "Boutique Exemple",
          orderNumber: "EX-18",
          carrier: null,
          trackingNumber: null,
          trackingUrl: null,
          status: "shipped",
          orderedOn: today,
          expectedOn: today,
          deliveredOn: null,
        },
        { itemId: mail.id, contextId: null, receivedOn: today },
        "owner",
      ),
    );
    // Un colis sans suivi reste un colis : l'action mène aux commandes.
    expect(await readFiche(db.pool, ref(`colis:${parcel!.itemId}`), today)).toMatchObject({
      tag: "Colis",
      when: "Attendu : aujourd'hui",
      primary: { label: "Voir les commandes", href: "/mails?vue=commandes#colis" },
    });
  });

  it("un module coupé ferme sa fiche ; un élément disparu est introuvable", async () => {
    const task = await createTask(db.pool, { title: "Cachée (essai 18)" }, "owner");
    await setModuleEnabled(db.pool, "taches", false, "owner");
    await expect(readFiche(db.pool, ref(`tache:${task.id}`), today)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await setModuleEnabled(db.pool, "taches", true, "owner");
    await expect(readFiche(db.pool, ref("tache:00000000-0000-4000-8000-000000000018"), today)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
