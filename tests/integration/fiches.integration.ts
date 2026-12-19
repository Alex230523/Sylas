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
import { createTreatment, getTreatment } from "@/domains/health/treatments";
import { confirmSlot, skipSlot } from "@/domains/health/intakes";
import { createAppointment, savePractitioner } from "@/domains/health/records";
import { createRoutine, updateSportSettings } from "@/domains/sport/plan";
import { createManualWorkout } from "@/domains/sport/workouts";
import type { FicheContext } from "@/domains/cockpit/fiches";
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

  describe("santé (plan unique 20)", () => {
    const until = new Date(Date.now() + 20 * 60_000);
    const open = (weather: FicheContext["weather"] = async () => null): FicheContext => ({ keyring, healthUntil: until, weather });
    const audits = async () =>
      Number((await db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM audit_log WHERE action = 'health.record_viewed'`)).rows[0]!.n);

    it("une prise : verrouillée, des heures et des nombres ; ouverte, le détail ; le créneau exact, sans double prise", async () => {
      const magnesium = await createTreatment(
        db.pool,
        keyring,
        { kind: "supplement", name: "Magnésium (essai 20)", details: "pendant le repas", times: ["20:00"], stock: 10 },
        "owner",
        today,
      );
      const slot = ref(`prises:${today}T20:00`);
      const locked = await readFiche(db.pool, slot, today);
      expect(locked).toMatchObject({
        tag: "Prise",
        title: "Prises de 20 h",
        when: "Aujourd'hui, 20 h",
        health: { locked: true },
        primary: { kind: "call", label: "C'est pris", path: "/api/medical/slots", body: { date: today, time: "20:00" } },
        secondary: { label: "Pas ce soir", path: "/api/medical/slots/saute", body: { date: today, time: "20:00" } },
      });
      expect(JSON.stringify(locked)).not.toContain("Magnésium");
      const before = await audits();
      const detailed = await readFiche(db.pool, slot, today, open());
      expect(await audits()).toBe(before + 1);
      expect(detailed.health).toEqual({ until: until.toISOString() });
      expect(detailed.facts.find((f) => f.label === "Magnésium (essai 20)")).toMatchObject({ sensitive: true });
      expect(detailed.facts.find((f) => f.label === "Magnésium (essai 20)")!.value).toContain("pendant le repas");
      expect(detailed.facts.find((f) => f.label === "Magnésium (essai 20)")!.value).toContain("suivi sur 14 jours : 0 prise");

      // « C'est pris » deux fois : une seule prise, le stock ne baisse qu'une fois ; « Pas ce soir » ensuite ne rend rien.
      expect(await confirmSlot(db.pool, { date: today, time: "20:00" }, "owner")).toBe(1);
      expect(await confirmSlot(db.pool, { date: today, time: "20:00" }, "owner")).toBe(0);
      expect(await skipSlot(db.pool, { date: today, time: "20:00" }, "owner")).toBe(0);
      expect((await getTreatment(db.pool, keyring, magnesium.id))!.stock).toBe(9);
      expect(await readFiche(db.pool, slot, today)).toMatchObject({
        primary: null,
        secondary: null,
        unavailable: [{ label: "C'est pris", reason: "tout ce créneau est déjà noté" }],
      });
      await expect(readFiche(db.pool, ref(`prises:${today}T03:00`), today)).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("« Pas ce soir » saute le créneau sans toucher au stock", async () => {
      const zinc = await createTreatment(
        db.pool,
        keyring,
        { kind: "supplement", name: "Zinc (essai 20)", times: ["21:30"], stock: 5 },
        "owner",
        today,
      );
      expect(await skipSlot(db.pool, { date: today, time: "21:30" }, "owner")).toBe(1);
      expect((await getTreatment(db.pool, keyring, zinc.id))!.stock).toBe(5);
      expect(await confirmSlot(db.pool, { date: today, time: "21:30" }, "owner")).toBe(0);
    });

    it("un rendez-vous de kiné : adresse et météo pour tous, motif et soignant seulement après reconfirmation", async () => {
      const doctor = await createPerson(db.pool, { givenName: "Kiné", familyName: "Exemple", inICloud: false }, "owner");
      await savePractitioner(db.pool, keyring, { personId: doctor.id, specialty: "Kinésithérapie" }, "owner");
      const id = await createAppointment(
        db.pool,
        keyring,
        {
          date: today,
          time: "17:00",
          practitionerId: doctor.id,
          reason: "Épaule (essai 20)",
          notes: "Douleur après le développé",
          calendarTitle: "Rendez-vous",
        },
        "owner",
      );
      const eventId = (await db.pool.query<{ e: string }>(`SELECT event_item_id AS e FROM health_appointments WHERE item_id = $1`, [id]))
        .rows[0]!.e;
      await db.pool.query(`UPDATE calendar_events SET location = 'Rue de l''Exemple 12, Bruxelles' WHERE item_id = $1`, [eventId]);
      const weather = async () =>
        ({
          place: "Bruxelles",
          current: { temperature: 6, code: 61, description: "pluie", windKmh: 10 },
          today: { min: 3, max: 7, code: 61, description: "pluie", precipitationChance: 80 },
          hours: [{ hour: "17:00", temperature: 5, code: 61, description: "pluie", precipitationChance: 80 }],
          fetchedAt: new Date(),
        }) as Awaited<ReturnType<FicheContext["weather"]>>;
      const locked = await readFiche(db.pool, ref(`evenement:${eventId}`), today, { keyring: null, healthUntil: null, weather });
      expect(locked).toMatchObject({
        tag: "Santé",
        title: "Rendez-vous",
        health: { locked: true },
        primary: { kind: "link", label: "Itinéraire", external: true },
      });
      expect(locked.facts.map((f) => f.label)).toEqual(["Adresse", "Météo"]);
      expect(JSON.stringify(locked)).not.toMatch(/Épaule|Kinésithérapie|développé/);
      const opened = await readFiche(db.pool, ref(`evenement:${eventId}`), today, open(weather));
      expect(opened.facts).toEqual(
        expect.arrayContaining([
          { label: "Avec", value: "Kiné Exemple · Kinésithérapie", sensitive: true },
          { label: "Motif", value: "Épaule (essai 20)", sensitive: true },
          { label: "À dire", value: "Douleur après le développé", sensitive: true },
        ]),
      );
      expect(opened.health).toEqual({ until: until.toISOString() });
    });

    it("la séance du jour : exercices, la dernière fois, forme seulement reconfirmée ; jamais deux fois", async () => {
      await updateSportSettings(db.pool, { trainingWeekdays: [1, 2, 3, 4, 5, 6, 7], readinessEnabled: true }, "owner");
      const routine = await createRoutine(
        db.pool,
        { name: "Séance B (essai 20)", content: "Tractions, rowing", lightContent: "Tractions" },
        "owner",
      );
      await createManualWorkout(
        db.pool,
        { sport: "strength", day: addDays(today, -3), time: "18:00", durationMinutes: 50, routineId: routine.id, feeling: 4 },
        "owner",
      );
      // La rotation : B faite il y a 3 jours, donc A aujourd'hui ; A faite il y a 6 jours (sa « dernière fois »).
      const a = await createRoutine(db.pool, { name: "Séance A (essai 20)", content: "Squats" }, "owner");
      await createManualWorkout(
        db.pool,
        { sport: "strength", day: addDays(today, -6), time: "18:00", durationMinutes: 40, routineId: a.id, feeling: 4 },
        "owner",
      );
      await db.pool.query(
        `INSERT INTO sport_readiness (day, level, reasons) VALUES ($1, 'low', '{short_night}') ON CONFLICT (day) DO UPDATE SET level = 'low', reasons = '{short_night}'`,
        [today],
      );
      const locked = await readFiche(db.pool, ref(`seance:${today}`), today);
      expect(locked.tag).toBe("Séance");
      expect(locked.health).toEqual({ locked: true });
      expect(locked.facts.some((f) => f.label === "Forme du jour")).toBe(false);
      expect(locked.primary).toMatchObject({ label: "Démarrer la séance" });
      const opened = await readFiche(db.pool, ref(`seance:${today}`), today, open());
      expect(opened.title).toBe("Séance : Séance A (essai 20)");
      expect(opened.facts).toEqual(
        expect.arrayContaining([
          { label: "Exercices", value: "Squats" },
          { label: "Forme du jour", value: expect.stringContaining("Forme basse"), sensitive: true },
        ]),
      );
      expect(opened.facts.find((f) => f.label === "La dernière fois")!.value).toMatch(/40 min · ressenti : bonne$/);
      // Faite aujourd'hui : rien à démarrer, et la raison est écrite.
      await createManualWorkout(db.pool, { sport: "strength", day: today, time: "00:01", durationMinutes: 45, routineId: a.id }, "owner");
      expect(await readFiche(db.pool, ref(`seance:${today}`), today)).toMatchObject({
        primary: null,
        unavailable: expect.arrayContaining([{ label: "Démarrer la séance", reason: "la séance du jour est déjà faite" }]),
      });
    });
  });
});
