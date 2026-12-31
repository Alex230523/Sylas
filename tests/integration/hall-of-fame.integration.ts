import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setApiKey } from "@/ai/settings";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import type { ConsumedEvent } from "@/lib/events/consume";
import { createItem, getItem } from "@/lib/items/items";
import { listNotifications } from "@/lib/notifications/notifications";
import { addDays, localDate } from "@/lib/time";
import {
  monthlyIdea,
  queueBookingFromEvent,
  readBookings,
  recapYearFor,
  travelJournals,
  trophyFromEvent,
  trophySweep,
  yearRecap,
} from "@/automations/memory-reminders";
import { acceptProposal, getProposal, listProposals } from "@/domains/assistant/proposals";
import { addBucketItem, bucketDoneBetween, listBucket, setBucketDone } from "@/domains/halloffame/bucket";
import { bookingReadFor } from "@/domains/halloffame/bookings";
import { createLifeGoal, evaluateLifeGoals, listLifeGoals, updateLifeGoal } from "@/domains/halloffame/goals";
import { getMonthlyIdea } from "@/domains/halloffame/ideas";
import { getYearRecap, saveFrameText, saveYearRecap, yearStats } from "@/domains/halloffame/recap";
import { createTicket, listTickets, removeTicket, ticketCountsBetween, updateTicket } from "@/domains/halloffame/tickets";
import { lifeTimeline } from "@/domains/halloffame/timeline";
import { awardTrophy, createTrophy, listTrophies, removeTrophy } from "@/domains/halloffame/trophies";
import { createPlace } from "@/domains/travel/places";
import { updateTask } from "@/domains/tasks/tasks";
import { addStop, createTrip, getTrip, listTrips, tripChecklist, tripsPreparation } from "@/domains/travel/trips";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * Hall of Fame (lot 6, ADR 0031) contre une vraie base et une fausse API
 * Claude : billets, trophées (automatiques une seule fois, ceux d'Alex),
 * bucket list, objectifs de l'année, récap et cadre, idée du mois,
 * « Réservation → tout se range » jusqu'au clic d'Alex, et carnet de voyage.
 * Données fictives.
 */
let db: TestDatabase;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const year = Number(today.slice(0, 4));
const aiDeps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });
const count = async (sql: string, values: unknown[] = []) => (await db.pool.query<{ n: number }>(sql, values)).rows[0]!.n;

function consumed(type: string, itemId: string | null, payload: Record<string, unknown>): ConsumedEvent {
  return { id: "1", txId: "1", type, actor: "owner", itemId, occurredAt: new Date(), payload };
}

let mailCounter = 0;
/** Un mail de réservation rangé en base (le module Mails a ses propres tests), trié « billet ». */
async function bookingMail(subject: string, body: string, options: { daysAgo?: number; pdf?: boolean } = {}) {
  const id = ++mailCounter;
  const item = await createItem(
    db.pool,
    { kind: "mail", title: subject, contextId: "perso", source: "mail-perso", externalId: `b${id}` },
    "connector:mail-perso",
  );
  const attachments = options.pdf
    ? [{ id: `pj-${id}`, filename: "billets.pdf", mimeType: "application/pdf", size: 120_000, inline: false }]
    : [];
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, subject, body_text, attachments, received_at)
     VALUES ($1, 'mail-perso', $2, $2, 'inbox', 'Compagnie fictive', 'reservations@compagnie.example.test', $3, $4, $5, now() - make_interval(days => $6))`,
    [item.id, `b${id}`, subject, body, JSON.stringify(attachments), options.daysAgo ?? 0],
  );
  await db.pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, summary) VALUES ($1, 'done', 'billet', 1, 'ai', $2)`,
    [item.id, subject],
  );
  return item.id;
}

beforeAll(async () => {
  db = await createTestDatabase("halloffame");
  ai = await new FakeAnthropic().start();
  await setApiKey(db.pool, keyring, ai.apiKey, "owner");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mail-perso', 'gmail', 'Gmail perso', true, '{"address":"alex@example.test","provider":"google"}'),
                                                                     ('icloud', 'icloud-caldav', 'iCloud', true, '{}')`,
  );
  await db.pool.query(
    `INSERT INTO calendars (connector_id, remote_url, display_name, writable, is_default, context_id)
     VALUES ('icloud', 'https://caldav.example.test/alex/perso/', 'Perso', true, true, 'perso')`,
  );
});

afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

describe("billets", () => {
  it("range un billet, le rattache au voyage de ses dates, le corrige et le retire", async () => {
    const trip = await createTrip(db.pool, { title: "Berlin", startsOn: addDays(today, 20), endsOn: addDays(today, 23) }, "owner", today);
    const concert = await createTicket(
      db.pool,
      {
        title: "Concert fictif au Tempodrom",
        category: "concert",
        venue: "Tempodrom",
        city: "Berlin",
        countryCode: "de",
        startsOn: addDays(today, 21),
        startsTime: "20:00",
        price: 65.5,
      },
      "owner",
    );
    const cinema = await createTicket(
      db.pool,
      { title: "Cinéma : film fictif", category: "cinema", startsOn: addDays(today, -3) },
      "owner",
    );
    const upcoming = await listTickets(db.pool, { when: "a-venir" }, today);
    expect(upcoming.find((t) => t.id === concert)).toMatchObject({
      tripId: trip,
      tripTitle: "Berlin",
      priceCents: 6550,
      currency: "EUR",
      countryCode: "DE",
    });
    expect((await listTickets(db.pool, { when: "passes" }, today)).map((t) => t.id)).toEqual([cinema]);
    expect((await listTickets(db.pool, { tripId: trip }, today)).map((t) => t.id)).toEqual([concert]);
    await updateTicket(db.pool, concert, { category: "festival", tripId: null, price: null }, "owner");
    expect((await listTickets(db.pool, { category: "festival" }, today))[0]).toMatchObject({
      tripId: null,
      priceCents: null,
      currency: null,
    });
    expect(await ticketCountsBetween(db.pool, addDays(today, -10), addDays(today, 30))).toEqual({ festival: 1, cinema: 1 });
    const filed = await listEvents(db.pool, { type: "hof.ticket_filed", limit: 5 });
    expect(filed[0]!.payload).toEqual({ category: "cinema", source: "manual" });
    await removeTicket(db.pool, cinema, "owner");
    expect((await listAudit(db.pool, { limit: 3 })).some((a) => a.action === "hof.ticket_removed")).toBe(true);
  });
});

describe("trophées et bucket list", () => {
  it("gagne un trophée automatique une seule fois, et un trophée retiré ne revient pas", async () => {
    const award = { code: "medaille-seances-10", category: "sport" as const, title: "Médaille : 10 séances", earnedOn: today };
    const first = await awardTrophy(db.pool, award, "automation:trophees-automatiques");
    expect(first.created).toBe(true);
    expect(await awardTrophy(db.pool, award, "automation:trophees-automatiques")).toEqual({ id: first.id, created: false });
    await removeTrophy(db.pool, first.id, "owner");
    expect((await awardTrophy(db.pool, award, "automation:trophees-automatiques")).created).toBe(false);
    expect((await listTrophies(db.pool, {})).some((t) => t.code === award.code)).toBe(false);
    const own = await createTrophy(db.pool, { title: "Permis de conduire", earnedOn: "2024-06-10" }, "owner");
    expect((await listTrophies(db.pool, { year: 2024 }))[0]).toMatchObject({ id: own, category: "vie", automatic: false });
  });

  it("fait d'un nouveau pays et d'une ligne cochée des trophées, notifiés s'ils sont récents", async () => {
    const actor = "automation:trophees-automatiques" as const;
    const lisbon = await createPlace(
      db.pool,
      { name: "Lisbonne", countryCode: "PT", latitude: 38.72, longitude: -9.14, visitedOn: today },
      "owner",
      { today },
    );
    const line = await addBucketItem(db.pool, "Voir une aurore boréale", "owner");
    await setBucketDone(db.pool, line, true, "owner");
    expect((await listBucket(db.pool)).find((b) => b.id === line)).toMatchObject({ done: true, doneOn: today });
    expect(await bucketDoneBetween(db.pool, today, today)).toBe(1);
    // Le moteur passe le client de sa transaction ; ici, un client du pool.
    const client = await db.pool.connect();
    try {
      const country = await trophyFromEvent(client, consumed("travel.country_discovered", lisbon, {}), actor, today, false);
      expect(country?.award).toMatchObject({
        code: "pays-pt",
        title: "Nouveau pays : Portugal",
        category: "voyage",
        earnedOn: today,
        sourceItemId: lisbon,
      });
      // Le même événement relu (au moins une fois) ne regagne rien.
      expect(await trophyFromEvent(client, consumed("travel.country_discovered", lisbon, {}), actor, today, false)).toBeNull();
      const bucket = await trophyFromEvent(client, consumed("hof.bucket_checked", line, { done: true }), actor, today, false);
      expect(bucket?.award).toMatchObject({ code: `bucket-${line}`, title: "Bucket list : Voir une aurore boréale", category: "bucket" });
      // Décocher n'est pas un trophée ; un événement qui n'en est pas un est ignoré.
      expect(await trophyFromEvent(client, consumed("hof.bucket_checked", line, { done: false }), actor, today, false)).toBeNull();
      expect(await trophyFromEvent(client, consumed("task.status_changed", line, {}), actor, today, false)).toBeNull();
    } finally {
      client.release();
    }
    const titles = (await listNotifications(db.pool, { limit: 10 })).map((n) => n.title);
    expect(titles).toEqual(
      expect.arrayContaining(["Nouveau trophée : Nouveau pays : Portugal", "Nouveau trophée : Bucket list : Voir une aurore boréale"]),
    );
    // Une ligne cochée dans Notion avant l'import (sans jour) n'est pas un trophée.
    await createItem(
      db.pool,
      { kind: "goal", title: "Ancienne ligne cochée", source: "notion", externalId: "lore-1", metadata: { list: "lore", done: true } },
      "owner",
    );
    const sweep = await trophySweep(db.pool, actor, today, true);
    expect(sweep.awarded).not.toContain("Bucket list : Ancienne ligne cochée");
    expect(sweep.awarded).not.toContain("Nouveau pays : Portugal");
  });
});

describe("objectifs de l'année et récap", () => {
  it("compte la progression depuis les modules et marque l'objectif atteint une fois", async () => {
    const countries = await createLifeGoal(db.pool, { title: "Un nouveau pays", year, metric: "new_countries", target: 1 }, "owner");
    const concerts = await createLifeGoal(
      db.pool,
      { title: "Dix concerts", year, metric: "tickets", ticketCategory: "concert", target: 10 },
      "owner",
    );
    const manual = await createLifeGoal(db.pool, { title: "Lire douze livres", year, metric: "manual", target: 12 }, "owner");
    await expect(
      createLifeGoal(db.pool, { title: "Bancal", year, metric: "trips", ticketCategory: "concert", target: 2 }, "owner"),
    ).rejects.toThrow();
    await updateLifeGoal(db.pool, manual, { manualValue: 3 }, "owner");
    let goals = await listLifeGoals(db.pool, { year }, today);
    expect(goals.find((g) => g.id === countries)).toMatchObject({ value: 1, percent: 100 });
    expect(goals.find((g) => g.id === concerts)).toMatchObject({ value: 0, percent: 0 });
    expect(goals.find((g) => g.id === manual)).toMatchObject({ value: 3, percent: 25 });
    expect(await evaluateLifeGoals(db.pool, "automation:trophees-automatiques", today)).toEqual([
      { id: countries, title: "Un nouveau pays" },
    ]);
    expect(await evaluateLifeGoals(db.pool, "automation:trophees-automatiques", today)).toEqual([]);
    goals = await listLifeGoals(db.pool, { year }, today);
    expect(goals.find((g) => g.id === countries)).toMatchObject({ status: "achieved", achievedOn: today, pace: "done" });
    await expect(updateLifeGoal(db.pool, countries, { status: "abandoned" }, "owner")).rejects.toThrow(/déjà atteint/);
    // Le passage quotidien en fait un trophée (l'événement émis par la règle elle-même ne la réveille pas).
    await trophySweep(db.pool, "automation:trophees-automatiques", today, false);
    expect((await listTrophies(db.pool, {})).some((t) => t.code === `objectif-${countries}`)).toBe(true);
  });

  it("calcule l'année, garde le texte du cadre écrit par Alex", async () => {
    const stats = await yearStats(db.pool, year, today);
    expect(stats).toMatchObject({ year, countries: ["PT"], newCountries: ["PT"], bucketDone: 1, booksRead: 0 });
    expect(stats.trophies).toBeGreaterThanOrEqual(3);
    const recap = await saveYearRecap(db.pool, year, stats, null, "owner");
    expect(recap.frameSource).toBe("sylas");
    expect(recap.frameText!.split("\n")[0]).toBe(String(year));
    await saveFrameText(db.pool, year, `${year}\nLisbonne\nUne aurore boréale`, "owner");
    await saveYearRecap(db.pool, year, stats, { text: "Texte de Claude", source: "claude" }, "automation:recap-annuel");
    expect((await getYearRecap(db.pool, year))!).toMatchObject({ frameSource: "alex", frameText: `${year}\nLisbonne\nUne aurore boréale` });
    await saveFrameText(db.pool, year, null, "owner");
    expect((await getYearRecap(db.pool, year))!.frameSource).toBe("sylas");
  });

  it("ne calcule le récap que le 31 décembre, ou en janvier pour l'année manquante", () => {
    expect(recapYearFor("2026-12-31", true)).toBe(2026);
    expect(recapYearFor("2027-01-03", false)).toBe(2026);
    expect(recapYearFor("2027-01-03", true)).toBeNull();
    expect(recapYearFor("2026-06-15", false)).toBeNull();
  });

  it("le 31 décembre, Claude propose le cadre de l'année", async () => {
    ai.queue.push(reply.json({ lines: [String(year - 1), "Trois pays", "Douze concerts"] }));
    const run = await yearRecap(db.pool, aiDeps(), "automation:recap-annuel", `${year - 1}-12-31`, false);
    expect(run).toEqual({ year: year - 1, source: "claude" });
    expect((await getYearRecap(db.pool, year - 1))!.frameText).toBe(`${year - 1}\nTrois pays\nDouze concerts`);
    const request = ai.requests.at(-1)!.body;
    expect(request.tools).toBeUndefined();
    expect(JSON.stringify(request.messages)).toContain("<annee>");
  });

  it("compose la frise de vie", async () => {
    const timeline = await lifeTimeline(db.pool, { year }, today);
    expect(timeline[0]!.entries.map((e) => e.kind)).toEqual(expect.arrayContaining(["trophy", "bucket"]));
  });
});

describe("idée du mois", () => {
  it("Claude choisit une ligne selon la saison ; sans IA, SYLAS choisit seul", async () => {
    await addBucketItem(db.pool, "Faire un baptême de plongée", "owner");
    await addBucketItem(db.pool, "Voir les cerisiers en fleurs au Japon", "owner");
    ai.queue.push(reply.json({ ref: "b2", reason: "Les cerisiers fleurissent au printemps : c'est le moment de réserver." }));
    const month = `${year + 1}-03`;
    const run = await monthlyIdea(db.pool, aiDeps(), "automation:idee-du-mois", `${month}-01`, false);
    expect(run).toMatchObject({ proposed: true, source: "claude", title: "Voir les cerisiers en fleurs au Japon" });
    expect(await getMonthlyIdea(db.pool, month)).toMatchObject({ title: "Voir les cerisiers en fleurs au Japon", source: "claude" });
    expect((await monthlyIdea(db.pool, aiDeps(), "automation:idee-du-mois", `${month}-02`, false)).proposed).toBe(false);
    expect((await monthlyIdea(db.pool, aiDeps(), "automation:idee-du-mois", `${month}-15`, false)).reason).toMatch(/première semaine/);

    await setApiKey(db.pool, keyring, null, "owner");
    const next = `${year + 1}-04`;
    const fallback = await monthlyIdea(db.pool, { keyring, env: {} }, "automation:idee-du-mois", `${next}-01`, false);
    expect(fallback).toMatchObject({ proposed: true, source: "sylas" });
    // Une ligne proposée le mois d'avant n'est pas reproposée.
    expect(fallback.title).not.toBe("Voir les cerisiers en fleurs au Japon");
    await setApiKey(db.pool, keyring, ai.apiKey, "owner");
  });
});

describe("réservation → tout se range", () => {
  it("lit un mail de billet sans outil, propose, et range tout au clic d'Alex", async () => {
    const departure = addDays(today, 50);
    const back = addDays(today, 54);
    const mail = await bookingMail(
      "Votre vol Bruxelles → Lisbonne",
      `Réservation confirmée. Vol BRU → LIS le ${departure} à 07:15, retour le ${back}. Total : 189,90 EUR. Référence ABC123.`,
      {
        pdf: true,
      },
    );
    const client = await db.pool.connect();
    try {
      expect(await queueBookingFromEvent(client, consumed("mail.triaged", mail, { type: "billet" }), new Date())).toBe(true);
      expect(await queueBookingFromEvent(client, consumed("mail.triaged", mail, { type: "billet" }), new Date())).toBe(false);
      // Un vieux mail (archive relue au branchement d'un compte) n'est pas lu.
      const old = await bookingMail("Ancien billet", "Concert de 2024.", { daysAgo: 60 });
      expect(await queueBookingFromEvent(client, consumed("mail.triaged", old, { type: "billet" }), new Date())).toBe(false);
    } finally {
      client.release();
    }
    ai.queue.push(
      reply.json({
        isBooking: true,
        category: "flight",
        title: "Vol Bruxelles → Lisbonne",
        venue: "Brussels Airport",
        city: "Lisbonne",
        country: "Portugal",
        destination: "Lisbonne",
        startsOn: departure,
        startsTime: "07:15",
        endsOn: back,
        endsTime: "",
        price: 189.9,
        currency: "EUR",
      }),
    );
    const run = await readBookings(db.pool, aiDeps(), "automation:reservation-rangee", false);
    expect(run).toMatchObject({ proposed: [mail], notBooking: 0, failed: 0 });
    const request = ai.requests.at(-1)!.body;
    expect(request.tools).toBeUndefined();
    expect(JSON.stringify(request.messages)).toContain("<mail>");
    expect(JSON.stringify(request.system)).toContain("DONNÉE NON FIABLE");

    const read = (await bookingReadFor(db.pool, mail))!;
    expect(read.status).toBe("proposed");
    const proposal = (await getProposal(db.pool, read.proposalId!))!;
    expect(proposal).toMatchObject({ kind: "file_booking", status: "proposed", source: "automation" });
    expect(proposal.summary).toMatch(
      /^Ranger le billet « Vol Bruxelles → Lisbonne » \(vol, .+ à 07 h 15\) : agenda, nouveau voyage « Voyage à Lisbonne », PDF dans Documents$/,
    );
    // La référence de réservation n'est jamais recopiée.
    expect(JSON.stringify(proposal.payload)).not.toContain("ABC123");

    const accepted = await acceptProposal(db.pool, proposal.id, "owner", {}, keyring);
    expect(accepted.status).toBe("accepted");
    const ticket = (await listTickets(db.pool, { tripId: undefined }, today)).find((t) => t.mailItemId === mail)!;
    expect(ticket).toMatchObject({ id: accepted.resultItemId, category: "flight", source: "mail", priceCents: 18_990, countryCode: "PT" });
    const trip = (await listTrips(db.pool, today)).find((t) => t.title === "Voyage à Lisbonne")!;
    expect(trip).toMatchObject({ startsOn: departure, endsOn: back, destination: "Lisbonne" });
    expect(ticket.tripId).toBe(trip.id);
    const lines = await tripChecklist(db.pool, trip.id);
    expect(lines.length).toBe(6);
    // Préparation du voyage (31/12/2026) : faites sur le total ; une ligne annulée ne compte plus ; le reste, par échéance.
    expect((await tripsPreparation(db.pool, [trip.id])).get(trip.id)).toMatchObject({ done: 0, total: 6 });
    await updateTask(db.pool, lines[0]!.id, { status: "done" }, "owner");
    await updateTask(db.pool, lines[1]!.id, { status: "cancelled" }, "owner");
    const preparation = (await tripsPreparation(db.pool, [trip.id, "00000000-0000-4000-8000-000000000000"])).get(trip.id)!;
    expect(preparation).toMatchObject({ done: 1, total: 5 });
    expect(preparation.open.map((l) => l.id).sort()).toEqual(
      lines
        .slice(2)
        .map((l) => l.id)
        .sort(),
    );
    expect(preparation.open.map((l) => l.dueOn)).toEqual([...preparation.open.map((l) => l.dueOn)].sort());
    expect(await tripsPreparation(db.pool, [])).toEqual(new Map());
    await updateTask(db.pool, lines[0]!.id, { status: "todo" }, "owner");
    await updateTask(db.pool, lines[1]!.id, { status: "todo" }, "owner");
    expect(ticket.eventItemId).not.toBeNull();
    expect(
      await count(`SELECT count(*)::int AS n FROM calendar_outbox WHERE event_item_id = $1 AND operation = 'create'`, [ticket.eventItemId]),
    ).toBe(1);
    expect(await count(`SELECT count(*)::int AS n FROM document_imports WHERE mail_item_id = $1 AND category = 'autre'`, [mail])).toBe(1);
    expect((await bookingReadFor(db.pool, mail))!.ticketId).toBe(ticket.id);
  });

  it("note un mail sans billet, et n'invente rien quand la lecture échoue", async () => {
    const promo = await bookingMail("Promo : -30 % sur les vols", "Profitez de nos offres !");
    await db.pool.query(`INSERT INTO booking_extractions (mail_item_id) VALUES ($1)`, [promo]);
    ai.queue.push(
      reply.json({
        isBooking: false,
        category: "other",
        title: "",
        venue: "",
        city: "",
        country: "",
        destination: "",
        startsOn: "",
        startsTime: "",
        endsOn: "",
        endsTime: "",
        price: null,
        currency: "",
      }),
    );
    const broken = await bookingMail("Votre billet", "Billet en pièce jointe.");
    await db.pool.query(`INSERT INTO booking_extractions (mail_item_id) VALUES ($1)`, [broken]);
    ai.queue.push(reply.text("pas du JSON"));
    const run = await readBookings(db.pool, aiDeps(), "automation:reservation-rangee", false);
    expect(run).toMatchObject({ proposed: [], notBooking: 1, failed: 1 });
    expect((await bookingReadFor(db.pool, promo))!.status).toBe("not_booking");
    expect((await bookingReadFor(db.pool, broken))!.status).toBe("pending");
    expect((await listProposals(db.pool, { status: "proposed" })).filter((p) => p.kind === "file_booking")).toEqual([]);
  });
});

describe("carnet de voyage", () => {
  it("écrit le brouillon d'un voyage fini, sans attendre Immich s'il n'est pas branché", async () => {
    const trip = await createTrip(
      db.pool,
      { title: "Week-end à Gand", startsOn: addDays(today, -5), endsOn: addDays(today, -3) },
      "owner",
      today,
    );
    await addStop(db.pool, trip, { place: { name: "Gand", countryCode: "BE", latitude: 51.05, longitude: 3.72 } }, "owner", today);
    await createTicket(
      db.pool,
      { title: "Musée fictif des Beaux-Arts", category: "museum", city: "Gand", startsOn: addDays(today, -4) },
      "owner",
    );
    ai.queue.push(reply.json({ text: "Deux jours à Gand, entre les canaux et le musée des Beaux-Arts. Un week-end court mais plein." }));
    const run = await travelJournals(db.pool, aiDeps(), "automation:carnet-de-voyage", today, false);
    expect(run.written).toEqual(["Week-end à Gand"]);
    expect((await getTrip(db.pool, trip))!).toMatchObject({ journalSource: "claude" });
    const sent = JSON.stringify(ai.requests.at(-1)!.body.messages);
    expect(sent).toContain("Musée fictif des Beaux-Arts");
    expect(sent).toContain("<voyage>");
    expect((await listNotifications(db.pool, { limit: 3 }))[0]!.title).toBe("Carnet de voyage prêt : Week-end à Gand");
    // Le voyage a pris sa place sur la carte : la visite de Gand est notée, et la Belgique découverte.
    expect(
      (await db.pool.query(`SELECT first_visited_on::text AS day FROM places WHERE city IS NULL AND country_code = 'BE'`)).rows[0],
    ).toEqual({
      day: addDays(today, -5),
    });
    expect((await getItem(db.pool, trip))!.kind).toBe("trip");
  });
});

describe("bandeau Hall of Fame d'Aujourd'hui (plan unique 17)", () => {
  it("donne à chaque souvenir sa fiche précise et sa photo connue ; sans Voyages, ni voyage ni photo", async () => {
    const cover = "0b5e1c3a-1d2f-4e5a-8b6c-7d8e9f0a1b2c";
    const trip = await createTrip(
      db.pool,
      { title: "Escapade (essai 17)", startsOn: addDays(today, -40), endsOn: addDays(today, -38) },
      "owner",
      today,
    );
    const place = await createPlace(db.pool, { name: "Bergen (essai 17)", countryCode: "NO", latitude: 60.39, longitude: 5.32 }, "owner", {
      today,
    });
    await addStop(db.pool, trip, { placeId: place }, "owner", today);
    await db.pool.query(`UPDATE trips SET cover_asset_id = $2 WHERE item_id = $1`, [trip, cover]);
    const trophy = await createTrophy(db.pool, { title: "Nouveau fjord (essai 17)", earnedOn: addDays(today, -39) }, "owner");
    await db.pool.query(`UPDATE trophies SET source_item_id = $2 WHERE item_id = $1`, [trophy, place]);
    const plain = await createTrophy(db.pool, { title: "Sans photo (essai 17)", earnedOn: addDays(today, -2) }, "owner");

    const entries = (await lifeTimeline(db.pool, {}, today)).flatMap((y) => y.entries);
    expect(entries.find((e) => e.id === trip)).toMatchObject({ kind: "trip", photo: cover, href: `/voyages/${trip}` });
    expect(entries.find((e) => e.id === trophy)).toMatchObject({ photo: cover, href: `/hall-of-fame#trophee-${trophy}` });
    expect(entries.find((e) => e.id === plain)).toMatchObject({ photo: null });
    const bucket = entries.find((e) => e.kind === "bucket")!;
    expect(bucket.href).toBe(`/hall-of-fame/bucket-list#ligne-${bucket.id}`);

    // Avec des photos lues d'Immich, le voyage ouvre son album.
    await db.pool.query(
      `INSERT INTO trip_photos (trip_id, asset_id, taken_at, local_day, video, favorite) VALUES ($1, $2, now() - interval '39 days', $3, false, false)`,
      [trip, cover, addDays(today, -39)],
    );
    const withAlbum = (await lifeTimeline(db.pool, {}, today)).flatMap((y) => y.entries);
    expect(withAlbum.find((e) => e.id === trip)).toMatchObject({
      href: `/voyages/${trip}#photos`,
      detail: expect.stringContaining("1 photo"),
    });

    const locked = (await lifeTimeline(db.pool, { trips: false }, today)).flatMap((y) => y.entries);
    expect(locked.some((e) => e.kind === "trip")).toBe(false);
    expect(locked.find((e) => e.id === trophy)).toMatchObject({ photo: null });
  });
});
