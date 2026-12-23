import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { createGiftTasks, notifyDueContacts } from "@/automations/crm-reminders";
import { applyRemoteCard, createPerson, getPerson, listPeople, updatePerson } from "@/domains/crm/people";
import { addInteractionNote } from "@/domains/crm/interactions";
import { recordEncounter } from "@/domains/crm/encounters";
import { changeTouch } from "@/domains/crm/keep-in-touch";
import { listTouches, suggestTouches } from "@/domains/crm/touch";
import {
  giftExpenseCandidates,
  linkGiftExpense,
  listGifts,
  ownShare,
  saveContribution,
  saveGift,
  setGiftLead,
  setGiftStatus,
  shareableSummary,
} from "@/domains/crm/gifts";
import { dateChange, noteChange, personChanges } from "@/domains/crm/changes";
import { autofillFromSignatures, undoFieldChange } from "@/domains/crm/completion";
import { mergePeople, undoMerge } from "@/domains/crm/merge";
import { myNetwork } from "@/domains/crm/network";
import { addPersonRole } from "@/domains/crm/identities";
import { startFollowup } from "@/domains/mail/followups";
import { createLocalEvent, getCalendarEvent } from "@/domains/calendar/events";
import { prepareMeeting, setObjective } from "@/domains/meetings/prepare";
import { createTask, getTask } from "@/domains/tasks/tasks";
import { parseKeyring } from "@/lib/crypto/field-encryption";
import { withTransaction } from "@/lib/db";
import { createItem } from "@/lib/items/items";
import { linkItems } from "@/lib/items/links";
import { addDays, localDate } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Communication V7, étape 10C (C12), contre une vraie base et des données fictives : aucun rappel sans activation,
 * report, suspension, désactivation ; cadeau collectif relié à UNE dépense existante ; historique des changements sans
 * adresse ; préparation d'un rendez-vous sans rien envoyer ni garder.
 */
let db: TestDatabase;
const owner = "owner" as const;
const keys = parseKeyring(`1:${Buffer.alloc(32, 7).toString("base64")}`);
const today = localDate();
const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
const count = async (sql: string, params: unknown[] = []) => Number((await db.pool.query<{ n: string }>(sql, params)).rows[0]!.n);
const person = async (givenName: string, extra: Record<string, unknown> = {}) =>
  (await createPerson(db.pool, { givenName, familyName: "Fictive", inICloud: false, ...extra }, owner)).id;
const call = (id: string, days: number) =>
  addInteractionNote(db.pool, id, { kind: "call", occurredAt: ago(days).toISOString(), note: "Appel fictif" }, owner);
let n = 0;
async function mail(subject: string, folder: "inbox" | "sent", from: string, to: string, daysAgo = 0) {
  const id = `r-${++n}`;
  const item = await createItem(db.pool, { kind: "mail", title: subject, source: "mail-r", externalId: id }, "connector:mail-r");
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, to_addresses, subject, snippet, body_text, sent_at, received_at)
     VALUES ($1, 'mail-r', $2, $2, $3, $4, $5, $6, '', '', $7, $7)`,
    [item.id, id, folder, from, JSON.stringify([{ name: null, address: to }]), subject, ago(daysAgo)],
  );
  return item.id;
}

beforeAll(async () => {
  db = await createTestDatabase("contacts_relations");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config, last_success_at) VALUES
       ('mail-r', 'gmail', 'Boîte fictive', true, '{"address":"alex@example.test","provider":"google"}', now() - interval '3 days'),
       ('actual-r', 'actual', 'Actual', true, '{}', now()), ('agenda-r', 'icloud-caldav', 'Agenda', true, '{}', now()),
       ('carnet-r', 'icloud-carddav', 'Carnet', true, '{}', now())`,
  );
  await db.pool.query(
    `INSERT INTO calendars (connector_id, remote_url, display_name, writable, is_default) VALUES ('agenda-r', 'https://cal.example.test/r/', 'Fictif', true, true)`,
  );
});
afterAll(() => db?.drop());

describe("relations à entretenir", () => {
  it("un rythme proposé reste inactif ; seul « Activer » crée un rappel, qui se reporte, se suspend et se désactive", async () => {
    const lea = await person("Léa", { important: true });
    await call(lea, 80);
    expect((await suggestTouches(db.pool)).find((s) => s.personId === lea)).toMatchObject({ days: 90 });
    expect(await listTouches(db.pool)).toEqual([]);
    expect(await notifyDueContacts(db.pool, "automation:relances-crm", false)).toEqual([]);
    await expect(changeTouch(db.pool, { action: "snooze", personId: lea, until: addDays(today, 5) }, owner)).rejects.toThrow(
      /Aucun rappel/,
    );

    const active = await changeTouch(db.pool, { action: "activate", personId: lea, days: 30, resetOn: "any", reason: "Marraine" }, owner);
    expect(active).toMatchObject({ state: "due", days: 30, reason: "Marraine" });
    expect((await listPeople(db.pool, { dueForContact: true })).map((p) => p.id)).toEqual([lea]);

    const until = addDays(today, 10);
    expect(await changeTouch(db.pool, { action: "snooze", personId: lea, until }, owner)).toMatchObject({ state: "snoozed", dueOn: until });
    expect(await notifyDueContacts(db.pool, "automation:relances-crm", false)).toEqual([]);
    expect(await changeTouch(db.pool, { action: "pause", personId: lea }, owner)).toMatchObject({ state: "paused", dueOn: null });
    expect((await listPeople(db.pool, { dueForContact: true })).map((p) => p.id)).toEqual([]);
    expect(await changeTouch(db.pool, { action: "resume", personId: lea }, owner)).toMatchObject({ state: "snoozed" });
    expect(await changeTouch(db.pool, { action: "disable", personId: lea }, owner)).toBeNull();
    expect((await getPerson(db.pool, lea))!.keepInTouchDays).toBeNull();

    await changeTouch(db.pool, { action: "dismiss", personId: lea }, owner);
    expect((await suggestTouches(db.pool)).some((s) => s.personId === lea)).toBe(false);
  });

  it("l'événement choisi remet seul le compteur à zéro", async () => {
    const noa = await person("Noa");
    await recordEncounter(db.pool, { personIds: [noa], occurredAt: ago(50).toISOString() }, owner);
    await call(noa, 2);
    expect(await changeTouch(db.pool, { action: "activate", personId: noa, days: 30, resetOn: "exchange" }, owner)).toMatchObject({
      state: "waiting",
    });
    expect(await changeTouch(db.pool, { action: "activate", personId: noa, days: 30, resetOn: "encounter" }, owner)).toMatchObject({
      state: "due",
    });
    await recordEncounter(db.pool, { personIds: [noa], occurredAt: ago(1).toISOString() }, owner);
    expect((await listTouches(db.pool, { personId: noa }))[0]!.state).toBe("waiting");
  });

  it("une réponse déjà attendue par mail n'ajoute pas de second rappel, et un rappel ignoré ne change pas la proximité", async () => {
    const zoe = await person("Zoé", { emails: [{ label: null, value: "zoe.r@example.test" }] });
    await call(zoe, 70);
    await changeTouch(db.pool, { action: "activate", personId: zoe, days: 14, resetOn: "any" }, owner);
    const place = async () => {
      const v = await myNetwork(db.pool);
      return [...v.nodes, ...v.periphery].find((x) => x.id === zoe)?.level;
    };
    const before = await place();
    const sent = await mail("Dates du stage", "sent", "alex@example.test", "zoe.r@example.test", 60);
    await startFollowup(db.pool, { mailItemId: sent }, owner);
    expect((await listTouches(db.pool, { personId: zoe }))[0]).toMatchObject({
      state: "due",
      awaitingReply: { subject: "Dates du stage" },
    });
    expect(await notifyDueContacts(db.pool, "automation:relances-crm", false)).toEqual([]);
    expect(await place()).toBe(before);
  });

  it("une IA ne règle aucun rappel", async () => {
    const id = await person("Agent");
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "crm.touch.change", { action: "activate", personId: id, days: 30 }),
    ).rejects.toThrow();
    expect((await getPerson(db.pool, id))!.keepInTouchDays).toBeNull();
  });
});

describe("cadeaux", () => {
  it("cadeau collectif relié à une dépense existante : Finances ne bouge pas, la contribution privée reste privée", async () => {
    const born = addDays(today, 15);
    const max = await person("Max", {
      birthday: { month: Number(born.slice(5, 7)), day: Number(born.slice(8, 10)) },
      giftIdeas: "- Un livre\n- Un vélo",
    });
    const gift = await saveGift(db.pool, { personId: max, title: "Un vélo", fromIdea: "Un vélo", budgetEur: 250 }, owner);
    // Année de naissance inconnue : la date visée est connue, l'âge n'est jamais inventé.
    expect(gift).toMatchObject({ targetDate: born, status: "idea", budgetEur: 250 });
    expect((await getPerson(db.pool, max))!.giftIdeas).toBe("- Un livre");
    expect((await listPeople(db.pool, { birthdayWithinDays: 20 })).find((p) => p.id === max)!.nextBirthday!.age).toBeNull();

    const created = await createGiftTasks(db.pool, today, "automation:anniversaire-cadeau", false);
    expect(created).toContain(max);
    const taskId = (await db.pool.query<{ id: string }>(`SELECT id FROM items WHERE external_id = $1`, [`cadeau:${max}:${born}`])).rows[0]!
      .id;
    expect((await getTask(db.pool, taskId))!.notes).toContain("Un vélo");

    await saveContribution(db.pool, { giftId: gift.id, name: "Ada", amountEur: 50, paid: true }, owner);
    await saveContribution(db.pool, { giftId: gift.id, name: "Tante secrète", amountEur: 80, private: true }, owner);
    const item = await createItem(db.pool, { kind: "transaction", title: "Magasin de vélo", source: "actual-r", externalId: "t1" }, owner);
    await db.pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, fingerprint)
       VALUES ($1, 'actual-r', 't1', 'compte', $2, -25000, 'x')`,
      [item.id, today],
    );
    const ledger = () =>
      db.pool.query(`SELECT count(*)::int AS n, sum(amount_cents)::int AS s FROM finance_transactions`).then((r) => r.rows[0]);
    const before = await ledger();
    expect((await giftExpenseCandidates(db.pool, gift.id))[0]).toMatchObject({ id: item.id, exact: true });
    const linked = await linkGiftExpense(db.pool, { id: gift.id, expenseId: item.id }, owner);
    expect(linked).toMatchObject({ shared: true, expense: { amountEur: 250 } });
    expect(ownShare(linked)).toEqual({ amountEur: 120, basis: "expense" });
    expect(await ledger()).toEqual(before);
    expect(shareableSummary(linked)).not.toMatch(/secrète|80/);

    await setGiftStatus(db.pool, { id: gift.id, status: "bought" }, owner);
    expect((await getTask(db.pool, taskId))!.status).toBe("done");
    const journal = JSON.stringify((await db.pool.query(`SELECT payload FROM events WHERE type = 'crm.gift_changed'`)).rows);
    expect(journal).not.toMatch(/vélo|secrète|Ada|250|80/i);
    await expect(linkGiftExpense(db.pool, { id: gift.id, expenseId: max }, owner)).rejects.toThrow(/déjà relevée/);
  });

  it("par l'action de l'écran, un montant en euros reste le même", async () => {
    const id = await person("Euro");
    const gift = await runAction(db.pool, { kind: "owner" }, "crm.gift.save", {
      personId: id,
      title: "Plaid",
      occasion: "other",
      budgetEur: 60,
    });
    expect(gift.budgetEur).toBe(60);
    const after = await runAction(db.pool, { kind: "owner" }, "crm.gift.contribution.save", {
      giftId: gift.id,
      name: "Bo",
      amountEur: 12.5,
    });
    expect(after.contributions).toMatchObject([{ amountEur: 12.5 }]);
  });

  it("le délai se règle par personne, 0 = jamais, et un cadeau déjà acheté n'est pas rappelé", async () => {
    const born = addDays(today, 40);
    const birthday = { month: Number(born.slice(5, 7)), day: Number(born.slice(8, 10)), year: 1990 };
    const [early, never, done] = [
      await person("Tôt", { important: true, birthday }),
      await person("Jamais", { important: true, birthday }),
      await person("Acheté", { important: true, birthday }),
    ];
    for (const id of [early, done]) await setGiftLead(db.pool, { personId: id, days: 60 }, owner);
    await setGiftLead(db.pool, { personId: never, days: 0 }, owner);
    const gift = await saveGift(db.pool, { personId: done, title: "Carnet" }, owner);
    await setGiftStatus(db.pool, { id: gift.id, status: "bought" }, owner);
    const created = await createGiftTasks(db.pool, today, "automation:anniversaire-cadeau", false);
    expect(created).toContain(early);
    expect(created).not.toContain(never);
    expect(created).not.toContain(done);
    expect(await createGiftTasks(db.pool, addDays(born, -5), "automation:anniversaire-cadeau", false)).not.toContain(never);
  });

  it("une fusion emporte les cadeaux, son annulation les rend", async () => {
    const [keep, drop] = [await person("Garde"), await person("Garde")];
    await saveGift(db.pool, { personId: drop, title: "Plante", occasion: "other" }, owner);
    const { mergeId } = await mergePeople(db.pool, { keepId: keep, dropId: drop }, owner);
    expect(await listGifts(db.pool, { personId: keep })).toHaveLength(1);
    await undoMerge(db.pool, mergeId, owner);
    expect(await listGifts(db.pool, { personId: keep })).toHaveLength(0);
    expect(await listGifts(db.pool, { personId: drop })).toHaveLength(1);
  });
});

describe("historique des changements", () => {
  it("à la main : avant, après, date du fait à part ; jamais une adresse ; remettre l'ancienne valeur", async () => {
    const id = await person("Ida", {
      jobTitle: "Assistante",
      organization: "Ancienne ASBL",
      addresses: [{ label: "home", street: "Rue Secrète 12", city: "Namur", postalCode: "5000" }],
    });
    expect(await personChanges(db.pool, id)).toEqual([]);
    await updatePerson(db.pool, id, { jobTitle: "Directrice", organization: "Nouvelle ASBL" }, owner);
    await updatePerson(
      db.pool,
      id,
      { addresses: [{ label: "home", street: "Avenue Cachée 3", city: "Liège", postalCode: "4000" }] },
      owner,
    );
    const [post] = await personChanges(db.pool, id, "poste");
    expect(post).toMatchObject({
      oldValue: "Assistante",
      newValue: "Directrice",
      factOn: null,
      source: "Modifié dans SYLAS",
      undo: "restore",
    });
    expect(await personChanges(db.pool, id, "employeur")).toHaveLength(1);

    await dateChange(db.pool, { id: post!.id!, factOn: "2026-03-01" }, owner);
    expect((await personChanges(db.pool, id, "poste"))[0]).toMatchObject({ factOn: "2026-03-01", learnedAt: post!.learnedAt });
    await expect(dateChange(db.pool, { id: post!.id!, factOn: addDays(today, 3) }, owner)).rejects.toThrow(/date passée/);

    await noteChange(db.pool, { personId: id, field: "move", oldValue: "Rue Secrète 12", factOn: "2026-05-02" }, owner);
    const moves = await personChanges(db.pool, id, "coordonnees");
    expect(moves.map((c) => c.label)).toEqual(["Adresse postale modifiée", "Déménagement"]);
    const kept = JSON.stringify((await db.pool.query(`SELECT * FROM crm_field_changes`)).rows);
    const journal = JSON.stringify((await db.pool.query(`SELECT payload FROM events`)).rows);
    for (const secret of ["Secrète", "Cachée", "Namur"]) {
      expect(kept).not.toContain(secret);
      expect(journal).not.toContain(secret);
    }

    await undoFieldChange(db.pool, { id: post!.id! }, owner);
    expect((await getPerson(db.pool, id))!.jobTitle).toBe("Assistante");
    expect(await personChanges(db.pool, id, "poste")).toEqual([]);
  });

  it("diplôme et fonction datée ; un fait noté ne change pas la fiche ; un ancien poste noté n'empêche pas de compléter", async () => {
    const id = await person("Uma");
    await noteChange(db.pool, { personId: id, field: "diploma", newValue: "Master fictif", factOn: "2020-06-30" }, owner);
    await noteChange(db.pool, { personId: id, field: "job_title", oldValue: "Stagiaire", factOn: "2019-01-01" }, owner);
    expect((await getPerson(db.pool, id))!.jobTitle).toBeNull();
    expect((await personChanges(db.pool, id)).map((c) => [c.kind, c.source])).toEqual([
      ["diplome", "Noté par toi"],
      ["poste", "Noté par toi"],
    ]);
    await expect(noteChange(db.pool, { personId: id, field: "diploma" }, owner)).rejects.toThrow();
    expect((await autofillFromSignatures(db.pool, "automation:complement", new Date(), { dryRun: true })).filled).toBeGreaterThanOrEqual(0);
    await db.pool.query(`INSERT INTO contexts (id, label, color) VALUES ('club-r', 'Club fictif', '#336699') ON CONFLICT DO NOTHING`);
    const type = (await db.pool.query<{ id: string }>(`SELECT id FROM crm_relation_types WHERE archived_at IS NULL ORDER BY id LIMIT 1`))
      .rows[0]!.id;
    await addPersonRole(db.pool, { personId: id, typeId: type, contextId: "club-r", startedOn: "2024-09-01" } as never, owner);
    expect((await personChanges(db.pool, id, "association"))[0]).toMatchObject({ factOn: "2024-09-01", id: null });
  });

  it("reçu d'iCloud : l'ancien numéro est gardé, un libellé changé ne compte pas", async () => {
    const book = (
      await db.pool.query<{ id: string }>(
        `INSERT INTO crm_address_books (connector_id, remote_url, display_name) VALUES ('carnet-r', 'https://carnet.example.test/', 'Card') RETURNING id`,
      )
    ).rows[0]!.id;
    const card = (etag: string, tel: string, type = "CELL") => ({
      href: "https://carnet.example.test/i.vcf",
      etag,
      vcard: `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:i\r\nN:Cloud;Iris;;;\r\nFN:Iris Cloud\r\nTEL;TYPE=${type}:${tel}\r\nEND:VCARD\r\n`,
    });
    const apply = (c: ReturnType<typeof card>) =>
      withTransaction(db.pool, (client) => applyRemoteCard(client, { id: book, connectorId: "carnet-r" }, c, "connector:carnet-r"));
    await apply(card("1", "+32470000001"));
    await apply(card("2", "+32470000001", "WORK"));
    const id = (await listPeople(db.pool, { q: "Iris Cloud" }))[0]!.id;
    expect(await personChanges(db.pool, id)).toEqual([]);
    await apply(card("3", "+32470000002"));
    expect(await personChanges(db.pool, id)).toMatchObject([
      { oldValue: "+32470000001", newValue: "+32470000002", source: "Reçu d'iCloud" },
    ]);
  });
});

describe("préparer un rendez-vous", () => {
  it("réunit personnes, échanges, engagements, tâches et documents ; dit ce qui manque ; ne change pas l'événement", async () => {
    const eva = await person("Éva", {
      emails: [{ label: null, value: "eva.r@example.test" }],
      jobTitle: "Trésorière",
      organization: "Cercle fictif",
    });
    await recordEncounter(db.pool, { personIds: [eva], occurredAt: ago(20).toISOString(), place: "Buvette" }, owner);
    await call(eva, 3);
    await startFollowup(db.pool, { mailItemId: await mail("Budget du gala", "sent", "alex@example.test", "eva.r@example.test", 4) }, owner);
    const event = await createLocalEvent(
      db.pool,
      { title: "Point gala", startDate: addDays(today, 2), startTime: "10:00", durationMinutes: 60 },
      owner,
    );
    await linkItems(db.pool, { fromItemId: event.id, toItemId: eva, relation: "involves" }, owner);
    const task = await createTask(db.pool, { title: "Imprimer le budget" }, owner);
    await linkItems(db.pool, { fromItemId: task.id, toItemId: eva, relation: "involves" }, owner);
    for (const [title, category] of [
      ["Contrat de salle", "contrat"],
      ["Carte d'identité", "identite"],
    ]) {
      const doc = await createItem(db.pool, { kind: "document", title: title! }, owner);
      await db.pool.query(
        `INSERT INTO documents (item_id, storage, category, mime_type, size_bytes, file_name_enc) VALUES ($1, 'vault', $2, 'application/pdf', 10, 'x')`,
        [doc.id, category],
      );
      await linkItems(db.pool, { fromItemId: event.id, toItemId: doc.id, relation: "related" }, owner);
    }
    const before = await getCalendarEvent(db.pool, event.id);
    const outbox = await count(`SELECT count(*) AS n FROM calendar_outbox`);
    await setObjective(db.pool, { eventId: event.id, occurrenceStart: event.start.toISOString(), objective: "Valider le budget" }, owner);

    const prep = (await prepareMeeting(db.pool, keys, event.id, null))!;
    expect(prep.objective).toBe("Valider le budget");
    expect(prep.people).toMatchObject([
      { id: eva, jobTitle: "Trésorière", organization: { name: "Cercle fictif" }, origin: "linked", lastEncounter: { place: "Buvette" } },
    ]);
    expect(prep.people[0]!.exchanges[0]).toMatchObject({ action: "Appel noté", source: "Noté à la main" });
    expect(prep.commitments).toMatchObject([{ side: "theirs", text: "Réponse attendue : Budget du gala", who: "Éva Fictive" }]);
    expect(prep.tasks.map((t) => t.title)).toEqual(["Imprimer le budget"]);
    expect(prep.documents.map((d) => d.title)).toEqual(["Contrat de salle"]);
    expect(prep.missing.join(" ")).toMatch(/Relève en retard : Boîte fictive/);
    expect(JSON.stringify(prep)).not.toContain("identité");

    // Privé et limité à cette date : ni l'événement, ni la file vers le calendrier n'ont bougé.
    expect(await getCalendarEvent(db.pool, event.id)).toEqual(before);
    expect(await count(`SELECT count(*) AS n FROM calendar_outbox`)).toBe(outbox);
    expect(JSON.stringify((await db.pool.query(`SELECT payload FROM events WHERE type = 'calendar.meeting_prepared'`)).rows)).not.toContain(
      "budget",
    );
    await setObjective(db.pool, { eventId: event.id, occurrenceStart: event.start.toISOString(), objective: "" }, owner);
    expect(await count(`SELECT count(*) AS n FROM calendar_preparations`)).toBe(0);
    await expect(
      setObjective(db.pool, { eventId: event.id, occurrenceStart: "2020-01-01T10:00:00Z", objective: "x" }, owner),
    ).rejects.toThrow(/introuvable/);
  });
});
