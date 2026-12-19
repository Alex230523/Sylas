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
import { setApiKey } from "@/ai/settings";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { linkItems } from "@/lib/items/links";
import { addDays } from "@/lib/time";
import { addInteractionNote } from "@/domains/crm/interactions";
import { createPerson } from "@/domains/crm/people";
import { createTicket } from "@/domains/halloffame/tickets";
import { createTrip } from "@/domains/travel/trips";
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
const keyring = parseKeyring(`test:${generateKey()}`);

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
      primary: { kind: "link", label: "Rejoindre la visio", href: "https://visio.example.test/club", external: true },
    });
    expect(fiche.facts[0]).toEqual({ label: "Lien", value: "visio.example.test (https://visio.example.test/club)" });
    expect(fiche.links.at(-1)).toMatchObject({ kind: "Agenda", href: `/agenda?semaine=${today}` });
    // Une date d'une série : ses heures à elle ; une date inventée n'ouvre rien.
    const plain = await createLocalEvent(db.pool, { title: "Dentiste (essai 18)", startDate: today, startTime: "15:00" }, "owner");
    const dated = await readFiche(db.pool, ref(`evenement:${plain.id}@${plain.start.toISOString()}`), today);
    expect(dated).toMatchObject({
      tag: "Rendez-vous",
      primary: { label: "Ouvrir le rendez-vous", href: `/agenda/evenements/${plain.id}?occurrence=${plain.start.toISOString()}` },
      secondary: null,
    });
    await expect(readFiche(db.pool, ref(`evenement:${event.id}@2001-01-01T00:00:00.000Z`), today)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("visio complète (plan unique 19) : invités, ordre du jour, rappel, liens ; préparer seulement avec l'assistant branché", async () => {
    const person = await createPerson(
      db.pool,
      { givenName: "Camille", familyName: "Exemple", emails: [{ label: "perso", value: "camille@example.test" }], inICloud: false },
      "owner",
    );
    const event = await createLocalEvent(
      db.pool,
      {
        title: "Budget du club (essai 19)",
        startDate: today,
        startTime: "11:00",
        endTime: "12:00",
        location: "https://visio.example.test/budget",
        notes: "Budget 2027, licences",
      },
      "owner",
    );
    // L'invitation vient d'ailleurs : des invités et un rappel 10 minutes avant, posés dans son objet iCalendar.
    await db.pool.query(`UPDATE calendar_events SET ics = replace(ics, 'END:VEVENT', $2) WHERE item_id = $1`, [
      event.id,
      [
        "ATTENDEE;CN=Camille:mailto:camille@example.test",
        "ATTENDEE:mailto:yan@example.test",
        "ORGANIZER:mailto:club@example.test",
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        "DESCRIPTION:Rappel",
        "TRIGGER:-PT10M",
        "END:VALARM",
        "END:VEVENT",
      ].join("\r\n"),
    ]);
    const note = await createItem(db.pool, { kind: "note", title: "Notes de la réunion budget" }, "owner");
    await linkItems(db.pool, { fromItemId: note.id, toItemId: event.id, relation: "prepares" }, "owner");
    const fiche = await readFiche(db.pool, ref(`evenement:${event.id}`), today);
    expect(fiche.facts).toEqual(
      expect.arrayContaining([
        { label: "Avec", value: "Camille Exemple + 2 autres invités" },
        { label: "Ordre du jour", value: "Budget 2027, licences" },
        { label: "Rappel", value: "10 minutes avant" },
      ]),
    );
    expect(fiche.links).toEqual(
      expect.arrayContaining([
        { kind: "Note", label: "Notes de la réunion budget", href: `/notes/${note.id}` },
        { kind: "Contact", label: "Camille Exemple", href: `/contacts/${person.id}` },
      ]),
    );
    // Sans clé Claude : l'action est omise, et la raison est écrite.
    expect(fiche.secondary).toBeNull();
    expect(fiche.unavailable).toEqual([{ label: "Préparer avec SYLAS", reason: "pas encore de clé Claude (Réglages › IA)" }]);
    await setModuleEnabled(db.pool, "assistant", false, "owner");
    expect((await readFiche(db.pool, ref(`evenement:${event.id}`), today)).unavailable).toEqual([
      { label: "Préparer avec SYLAS", reason: "l'assistant est coupé dans Réglages" },
    ]);
    await setModuleEnabled(db.pool, "assistant", true, "owner");
    await setApiKey(db.pool, keyring, "sk-ant-essai-0000000000000000000000", "owner");
    expect((await readFiche(db.pool, ref(`evenement:${event.id}`), today)).secondary).toEqual({
      kind: "link",
      label: "Préparer avec SYLAS",
      href: `/assistant?preparer=${encodeURIComponent(`evenement:${event.id}`)}`,
    });
    await setApiKey(db.pool, keyring, null, "owner");
  });

  it("un créneau de vacances se lit et mène à Vacances, sans rien d'autre", async () => {
    const trip = await createTrip(db.pool, { title: "Séjour (essai 19)", startsOn: today, endsOn: addDays(today, 3) }, "owner", today);
    const event = await createLocalEvent(db.pool, { title: "Congé (essai 19)", startDate: today, allDay: true }, "owner");
    await db.pool.query(`UPDATE items SET context_id = 'vacances' WHERE id = $1`, [event.id]);
    expect(await readFiche(db.pool, ref(`evenement:${event.id}`), today)).toMatchObject({
      tag: "Vacances",
      when: "Aujourd'hui, toute la journée",
      primary: { kind: "link", label: "Ouvrir dans Vacances", href: `/voyages/${trip}` },
      secondary: null,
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

  it("anniversaire complet puis partiel (plan unique 19) : âge seulement si l'année est connue, un brouillon, un rappel", async () => {
    const [month, day] = [Number(today.slice(5, 7)), Number(today.slice(8, 10))];
    const sam = await createPerson(
      db.pool,
      {
        givenName: "Sam",
        familyName: "Exemple",
        birthday: { month, day, year: Number(today.slice(0, 4)) - 31 },
        giftIdeas: "Livre de cuisine",
        customFields: [
          { label: "Cadeau 2025", value: "Un jeu de société" },
          { label: "Ville", value: "Ixelles" },
        ],
        inICloud: false,
      },
      "owner",
    );
    await addInteractionNote(
      db.pool,
      sam.id,
      { kind: "message", occurredAt: new Date(Date.now() - 12 * 86_400_000), note: "Bonne année" },
      "owner",
    );
    const fiche = await readFiche(db.pool, ref(`anniversaire:${sam.id}`), today);
    expect(fiche).toMatchObject({ tag: "Anniversaire", title: "Sam Exemple a 31 ans", when: "Aujourd'hui" });
    expect(fiche.facts).toEqual([
      { label: "Dernier échange", value: "Message il y a 12 jours" },
      { label: "Idées notées", value: "Livre de cuisine" },
      { label: "Précédent cadeau", value: "Un jeu de société" },
      { label: "Adresse", value: "Ixelles" },
    ]);
    expect(fiche.links[0]).toEqual({ kind: "Contact", label: "Fiche de Sam", href: `/contacts/${sam.id}` });
    expect(fiche.primary).toMatchObject({
      kind: "draft",
      label: "Écrire un message",
      text: expect.stringContaining("Joyeux anniversaire Sam"),
    });
    expect(fiche.secondary).toMatchObject({
      kind: "call",
      label: "Rappeler plus tard",
      path: "/api/tasks",
      method: "POST",
      body: { title: "Souhaiter l'anniversaire de Sam", dueOn: addDays(today, 1) },
      keepOpen: true,
    });

    // Partiel : sans année, sans échange, sans idée — rien d'inventé.
    const later = addDays(today, 5);
    const lou = await createPerson(
      db.pool,
      { givenName: "Lou", birthday: { month: Number(later.slice(5, 7)), day: Number(later.slice(8, 10)) }, inICloud: false },
      "owner",
    );
    const partial = await readFiche(db.pool, ref(`anniversaire:${lou.id}`), today);
    expect(partial).toMatchObject({ title: "Anniversaire de Lou", facts: [] });
    expect(partial.when).toMatch(/, dans 5 jours$/);
    expect(partial.secondary).toMatchObject({ body: { dueOn: later } });
    expect((partial.primary as { text: string }).text).not.toMatch(/ans/);
    // Pas d'anniversaire sur la fiche : pas de fenêtre.
    const none = await createPerson(db.pool, { givenName: "Sans date", inICloud: false }, "owner");
    await expect(readFiche(db.pool, ref(`anniversaire:${none.id}`), today)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("voyage (plan unique 19) : deux fuseaux, billet absent, fuseau inconnu, et aucune commande de la maison", async () => {
    const start = addDays(today, 2);
    const trip = await createTrip(
      db.pool,
      { title: "Lisbonne (essai 19)", destination: "Lisbonne", startsOn: start, endsOn: addDays(start, 3) },
      "owner",
      today,
    );
    const bare = await readFiche(db.pool, ref(`voyage:${trip}`), today);
    expect(bare).toMatchObject({
      tag: "Voyage",
      title: "Départ : Lisbonne (essai 19)",
      primary: { label: "Ouvrir le voyage", href: `/voyages/${trip}` },
      secondary: { label: "Checklist", href: `/voyages/${trip}#checklist` },
    });
    expect(bare.facts).toEqual(
      expect.arrayContaining([
        { label: "Trajet", value: "Aucun billet de transport avec une heure : ajoute-le dans Billets" },
        { label: "Maison", value: "Pas de mode absence prévu (rien ne se déclenche sans ta validation)" },
        { label: "Checklist", value: "vide" },
      ]),
    );
    expect(bare.links.some((l) => l.kind === "Billet")).toBe(false);

    // Bruxelles 09:05 → Lisbonne : l'arrivée se lit à l'heure de là-bas (une heure de moins en hiver comme en été).
    const flight = await createTicket(
      db.pool,
      {
        title: "Vol Bruxelles → Lisbonne",
        category: "flight",
        city: "Lisbonne",
        countryCode: "pt",
        startsOn: start,
        startsTime: "09:05",
        endsOn: start,
        endsTime: "11:50",
        tripId: trip,
      },
      "owner",
    );
    const events = async () => Number((await db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM events`)).rows[0]!.n);
    const before = await events();
    const full = await readFiche(db.pool, ref(`voyage:${trip}`), today);
    expect(await events()).toBe(before);
    expect(full.when).toContain(", 09:05");
    expect(full.facts).toContainEqual({
      label: "Trajet",
      value: "Vol Bruxelles → Lisbonne · départ 09:05 (heure de Bruxelles) → arrivée 10:50 (heure de Lisbonne, 11:50 à Bruxelles)",
    });
    expect(full.links[0]).toEqual({ kind: "Billet", label: "Vol Bruxelles → Lisbonne", href: `/hall-of-fame/billets#billet-${flight}` });

    // Un pays à plusieurs fuseaux : SYLAS ne devine pas.
    const far = await createTrip(db.pool, { title: "New York (essai 19)", startsOn: start, endsOn: addDays(start, 5) }, "owner", today);
    await createTicket(
      db.pool,
      {
        title: "Vol vers New York",
        category: "flight",
        city: "New York",
        countryCode: "us",
        startsOn: start,
        startsTime: "10:00",
        endsOn: start,
        endsTime: "18:30",
        tripId: far,
      },
      "owner",
    );
    expect((await readFiche(db.pool, ref(`voyage:${far}`), today)).facts).toContainEqual({
      label: "Trajet",
      value: "Vol vers New York · départ 10:00 (heure de Bruxelles) → arrivée 18:30 (heure de Bruxelles ; fuseau de New York inconnu)",
    });
  });
});
