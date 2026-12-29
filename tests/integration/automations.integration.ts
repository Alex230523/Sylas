import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { emitEvent, listEvents } from "@/lib/events/events";
import { createItem } from "@/lib/items/items";
import { listNotifications } from "@/lib/notifications/notifications";
import { setModuleEnabled } from "@/lib/modules/settings";
import { addDays, localDate } from "@/lib/time";
import { setApiKey } from "@/ai/settings";
import { saveOAuthApp } from "@/connectors/oauth";
import { captureTask } from "@/domains/tasks/capture";
import { listDayReview } from "@/domains/tasks/day-review";
import { moveTaskToDay } from "@/automations/plan-task";
import { createTask, getTask, setTaskStatus } from "@/domains/tasks/tasks";
import { acceptProposal, createProposal, listProposals, rejectProposal } from "@/domains/assistant/proposals";
import { BUILTIN_RULES } from "@/automations/catalog";
import { processAutomationEvents, runDueAutomations, startAutomations, testAutomation, type EngineDeps } from "@/automations/engine";
import {
  deleteCustomRule,
  getRule,
  listRuleRuns,
  listRules,
  requestRuleRun,
  saveCustomRule,
  setRuleEnabled,
  setRuleSchedule,
  syncBuiltinRules,
} from "@/automations/store";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * Centre d'automatisations (ADR 0020) contre une vraie base et une fausse API
 * Claude : catalogue et choix d'Alex, règles d'Alex, une seule application
 * par événement, règle en échec isolée, horaires, « Lancer maintenant »,
 * « Tester » sans écriture, propositions validées par Alex, et les règles du
 * lot 2 (réponses suivies, tâches fermées, semaine planifiée, captures).
 */
let db: TestDatabase;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const deps = (now?: Date): EngineDeps => ({
  ai: { keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } },
  ...(now ? { now: () => now } : {}),
});
const count = async (sql: string, values: unknown[] = []) => (await db.pool.query<{ n: number }>(sql, values)).rows[0]!.n;
const due = (id: string) => db.pool.query(`UPDATE automation_rules SET next_run_at = now() - interval '1 minute' WHERE id = $1`, [id]);

let mailCounter = 0;
/** Mail rangé directement en base (le module Mails a ses propres tests), puis l'événement que le tri émettrait. */
async function mail(input: { subject: string; type: string; urgency?: number; thread?: string; dueOn?: string | null; summary?: string }) {
  const id = ++mailCounter;
  const item = await createItem(
    db.pool,
    { kind: "mail", title: input.subject, contextId: "tigerstorm", source: "mail-club", externalId: `m${id}` },
    "connector:mail-club",
  );
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, subject, snippet, received_at)
     VALUES ($1, 'mail-club', $2, $3, 'inbox', 'Fédération', 'secretariat@federation.example.test', $4, '', now() - make_interval(mins => $5))`,
    [item.id, `m${id}`, input.thread ?? `fil-${id}`, input.subject, 1000 - id],
  );
  await db.pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, summary, due_on, needs_reply) VALUES ($1, 'done', $2, $3, 'ai', $4, $5, true)`,
    [item.id, input.type, input.urgency ?? 2, input.summary ?? input.subject, input.dueOn ?? null],
  );
  await emitEvent(db.pool, {
    type: "mail.triaged",
    actor: "automation:tri-des-mails",
    itemId: item.id,
    payload: {
      type: input.type as "action",
      urgency: input.urgency ?? 2,
      method: "ai",
      needsReply: true,
      hasDue: Boolean(input.dueOn),
      parcel: false,
      appRequest: false,
    },
  });
  return item.id;
}

beforeAll(async () => {
  db = await createTestDatabase("automations");
  ai = await new FakeAnthropic().start();
  await setApiKey(db.pool, keyring, ai.apiKey, "owner");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mail-club', 'gmail', 'Gmail du club', true, '{"address":"club@example.test"}')`,
  );
  await startAutomations(db.pool);
});

afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

describe("catalogue et choix d'Alex", () => {
  it("inscrit chaque règle avec son réglage par défaut, et garde les choix d'Alex", async () => {
    const rules = await listRules(db.pool);
    expect(rules.map((r) => r.id)).toEqual(BUILTIN_RULES.map((r) => r.id));
    expect(rules.find((r) => r.id === "ranger-les-newsletters")).toMatchObject({
      enabled: false,
      catalog: { outbound: expect.any(String) },
    });
    expect(rules.find((r) => r.id === "briefing-du-matin")?.nextRunAt).toBeInstanceOf(Date);

    await setRuleEnabled(db.pool, "digest-newsletters", false, "owner");
    await setRuleSchedule(db.pool, "briefing-du-matin", { kind: "daily", at: "07:15" }, "owner");
    await syncBuiltinRules(db.pool);
    expect((await getRule(db.pool, "digest-newsletters"))!.enabled).toBe(false);
    const briefing = (await getRule(db.pool, "briefing-du-matin"))!;
    expect(briefing.schedule).toEqual({ kind: "daily", at: "07:15" });
    expect(briefing.nextRunAt!.getTime()).toBeGreaterThan(Date.now());

    await setRuleSchedule(db.pool, "briefing-du-matin", null, "owner");
    expect((await getRule(db.pool, "briefing-du-matin"))!.schedule).toEqual({ kind: "daily", at: "06:30" });
    await expect(setRuleSchedule(db.pool, "mail-vers-tache", { kind: "daily", at: "08:00" }, "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await setRuleEnabled(db.pool, "digest-newsletters", true, "owner");
    expect((await listAudit(db.pool, { limit: 5 })).map((a) => a.action)).toContain("automations.rule_toggled");
  });

  it("crée, nomme et supprime les règles d'Alex, jamais celles de SYLAS", async () => {
    const definition = { trigger: { event: "task.completed" as const }, action: { type: "notify" as const, title: "Bravo !" } };
    const first = await saveCustomRule(db.pool, { name: "Félicitations à la fin d'une tâche", definition }, "owner");
    const second = await saveCustomRule(db.pool, { name: "Félicitations à la fin d'une tâche", definition }, "owner");
    expect(first.id).toBe("regle-felicitations-a-la-fin-d-une-tache");
    expect(second.id).toBe("regle-felicitations-a-la-fin-d-une-tache-2");
    await deleteCustomRule(db.pool, first.id, "owner");
    await deleteCustomRule(db.pool, second.id, "owner");
    await expect(deleteCustomRule(db.pool, "briefing-du-matin", "owner")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveCustomRule(db.pool, { name: "x", definition }, "owner", { id: "briefing-du-matin" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      saveCustomRule(db.pool, { name: "x", definition: { ...definition, action: { type: "send_mail" } } as never }, "owner"),
    ).rejects.toThrow();
  });
});

describe("règles qui réagissent au journal", () => {
  it("applique une règle d'Alex une fois par événement, et isole une règle en échec", async () => {
    await saveCustomRule(
      db.pool,
      {
        name: "Rangement après un match",
        definition: {
          trigger: { event: "task.completed" },
          conditions: { contextId: "tigerstorm" },
          action: { type: "create_task", title: "Ranger le matériel ({titre})", dueInDays: 1 },
        },
      },
      "owner",
    );
    await saveCustomRule(
      db.pool,
      {
        name: "Règle cassée",
        definition: { trigger: { event: "task.completed" }, action: { type: "create_task", title: "x", contextId: "contexte-inconnu" } },
      },
      "owner",
    );
    const match = await createTask(db.pool, { title: "Match contre Liège", contextId: "tigerstorm" }, "owner");
    await setTaskStatus(db.pool, match.id, "done", "owner");
    await processAutomationEvents(db.pool, deps());

    const created = (
      await db.pool.query<{ id: string; title: string; due_on: string }>(
        `SELECT i.id, i.title, t.due_on FROM tasks t JOIN items i ON i.id = t.item_id WHERE i.title LIKE 'Ranger%'`,
      )
    ).rows;
    expect(created).toEqual([{ id: expect.any(String), title: "Ranger le matériel (Match contre Liège)", due_on: addDays(today, 1) }]);
    const runs = await listRuleRuns(db.pool, { ruleId: "regle-rangement-apres-un-match" });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "ok", trigger: "event", summary: "1 tâche créée", dryRun: false });
    expect(runs[0]!.itemIds).toContain(match.id);
    // La règle cassée échoue seule, Alex est prévenu, la lecture du journal continue.
    expect((await listRuleRuns(db.pool, { ruleId: "regle-regle-cassee" }))[0]).toMatchObject({ status: "error" });
    expect((await listNotifications(db.pool)).map((n) => n.title)).toContain("Automatisation en échec : Règle cassée");
    expect((await listEvents(db.pool, { type: "automation.rule_failed", limit: 5 }))[0]!.payload).toEqual({ ruleId: "regle-regle-cassee" });

    // Relire tout le journal (panne simulée) ne recrée rien.
    await db.pool.query(`UPDATE event_cursors SET last_tx_id = '0', last_event_id = 0 WHERE consumer = 'automations'`);
    await processAutomationEvents(db.pool, deps());
    expect(await count(`SELECT count(*)::int AS n FROM items WHERE title LIKE 'Ranger%'`)).toBe(1);
    await deleteCustomRule(db.pool, "regle-regle-cassee", "owner");
  });

  it("ferme la tâche d'un mail auquel Alex répond, et suit la réponse quand il le demande", async () => {
    const mailId = await mail({
      subject: "Feuille de match à renvoyer",
      type: "action",
      urgency: 3,
      thread: "fil-feuille",
      dueOn: addDays(today, 2),
    });
    await processAutomationEvents(db.pool, deps());
    const [task] = (
      await db.pool.query<{ id: string; status: string }>(
        `SELECT t.item_id AS id, t.status FROM tasks t JOIN item_links l ON l.from_item_id = t.item_id WHERE l.to_item_id = $1`,
        [mailId],
      )
    ).rows;
    expect(task).toMatchObject({ status: "todo" });

    // Alex répond depuis SYLAS avec « Suivre la réponse » coché.
    await db.pool.query(
      `INSERT INTO mail_drafts (mail_item_id, status, to_addresses, subject, body, follow_up, message_id_header, sent_at)
       VALUES ($1, 'sent', '[]', 'Re: Feuille', 'Voici la feuille.', true, '<x@example.test>', now())`,
      [mailId],
    );
    await emitEvent(db.pool, {
      type: "mail.sent",
      actor: "connector:mail-club",
      itemId: mailId,
      payload: { connectorId: "mail-club", followUp: true },
    });
    await processAutomationEvents(db.pool, deps());
    expect((await getTask(db.pool, task!.id))!.status).toBe("done");
    const waiting = (
      await db.pool.query<{ id: string; title: string; due_on: string; waiting_for: string }>(
        `SELECT i.id, i.title, t.due_on, t.waiting_for FROM tasks t JOIN items i ON i.id = t.item_id WHERE t.status = 'waiting'`,
      )
    ).rows;
    expect(waiting).toEqual([
      {
        id: expect.any(String),
        title: "Réponse attendue : Feuille de match à renvoyer",
        due_on: addDays(today, 5),
        waiting_for: "Fédération",
      },
    ]);

    // Cinq jours plus tard, sans réponse : une relance est préparée, jamais envoyée.
    await db.pool.query(`UPDATE tasks SET due_on = $2 WHERE item_id = $1`, [waiting[0]!.id, today]);
    ai.queue.push(reply.text("Bonjour, je me permets de revenir vers vous au sujet de la feuille de match. Alex"));
    await due("en-attente-de-reponse");
    await runDueAutomations(db.pool, deps());
    expect((await getTask(db.pool, waiting[0]!.id))!.dueOn).toBe(addDays(today, 5));
    const draft = (
      await db.pool.query(`SELECT status, ai_generated FROM mail_drafts WHERE mail_item_id = $1 AND status = 'draft'`, [mailId])
    ).rows[0];
    expect(draft).toEqual({ status: "draft", ai_generated: true });
    expect(await count(`SELECT count(*)::int AS n FROM mail_outbox`)).toBe(0);
    expect((await listNotifications(db.pool)).map((n) => n.title)).toContain("Pas de réponse : une relance est prête");
    expect(JSON.stringify(ai.requests.at(-1)!.body.messages)).toContain("Relance courte et polie");

    // La réponse arrive dans le même fil : le suivi se ferme seul.
    await mail({ subject: "Re: Feuille de match à renvoyer", type: "info", thread: "fil-feuille" });
    const reply2 = (
      await db.pool.query<{ item_id: string }>(`SELECT item_id FROM mail_messages WHERE subject = 'Re: Feuille de match à renvoyer'`)
    ).rows[0]!.item_id;
    await db.pool.query(`UPDATE mail_messages SET received_at = now() WHERE item_id = $1`, [reply2]);
    await emitEvent(db.pool, {
      type: "mail.received",
      actor: "connector:mail-club",
      itemId: reply2,
      payload: { connectorId: "mail-club", folder: "inbox" },
    });
    await processAutomationEvents(db.pool, deps());
    expect((await getTask(db.pool, waiting[0]!.id))!.status).toBe("done");
  });

  it("ne range les newsletters chez le fournisseur que si Alex allume la règle", async () => {
    await mail({ subject: "Lettre du club voisin", type: "newsletter", urgency: 1 });
    await processAutomationEvents(db.pool, deps());
    expect(await count(`SELECT count(*)::int AS n FROM mail_outbox WHERE operation = 'archive'`)).toBe(0);
    await setRuleEnabled(db.pool, "ranger-les-newsletters", true, "owner");
    await mail({ subject: "Promotions de la semaine", type: "newsletter", urgency: 1 });
    await processAutomationEvents(db.pool, deps());
    expect(await count(`SELECT count(*)::int AS n FROM mail_outbox WHERE operation = 'archive'`)).toBe(1);
    const [event] = await listEvents(db.pool, { type: "mail.archive_requested", limit: 1 });
    expect(event!.payload).toMatchObject({ automatic: true });
    await setRuleEnabled(db.pool, "ranger-les-newsletters", false, "owner");
  });
});

describe("règles programmées", () => {
  it("tournent à leur heure, une seule fois, et sur demande", async () => {
    ai.queue.push(reply.text("Bonjour Alex, journée calme."));
    await due("briefing-du-matin");
    expect(await runDueAutomations(db.pool, deps())).toBeGreaterThanOrEqual(1);
    const [run] = await listRuleRuns(db.pool, { ruleId: "briefing-du-matin" });
    expect(run).toMatchObject({ status: "ok", trigger: "schedule", summary: "briefing du jour rédigé" });
    const rule = (await getRule(db.pool, "briefing-du-matin"))!;
    expect(rule).toMatchObject({ lastStatus: "ok" });
    expect(rule.nextRunAt!.getTime()).toBeGreaterThan(Date.now());
    const calls = ai.requests.length;
    await runDueAutomations(db.pool, deps());
    expect(ai.requests).toHaveLength(calls);

    // « Lancer maintenant » : le briefing du jour existe déjà, rien n'est réécrit.
    await requestRuleRun(db.pool, "briefing-du-matin", "owner");
    await runDueAutomations(db.pool, deps());
    expect((await listRuleRuns(db.pool, { ruleId: "briefing-du-matin" }))[0]).toMatchObject({ status: "skipped", trigger: "manual" });
    await expect(requestRuleRun(db.pool, "mail-vers-tache", "owner")).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("passent sans erreur quand l'IA est indisponible ou qu'un module est coupé", async () => {
    await setApiKey(db.pool, keyring, null, "owner");
    await requestRuleRun(db.pool, "revue-du-dimanche", "owner");
    await runDueAutomations(db.pool, deps());
    expect((await listRuleRuns(db.pool, { ruleId: "revue-du-dimanche" }))[0]).toMatchObject({
      status: "skipped",
      summary: expect.stringContaining("IA indisponible"),
    });
    await setApiKey(db.pool, keyring, ai.apiKey, "owner");

    await setModuleEnabled(db.pool, "mega-hub", false, "owner");
    await requestRuleRun(db.pool, "point-hebdo-hub", "owner");
    await runDueAutomations(db.pool, deps());
    expect((await listRuleRuns(db.pool, { ruleId: "point-hebdo-hub" }))[0]).toMatchObject({
      status: "skipped",
      summary: "un module requis est coupé",
    });
    await setModuleEnabled(db.pool, "mega-hub", true, "owner");
  });

  it("préviennent avant l'expiration d'un secret OAuth", async () => {
    await saveOAuthApp(
      db.pool,
      keyring,
      { provider: "microsoft", clientId: "client-id-test", clientSecret: "secret-test-0000", secretExpiresOn: addDays(today, 10) },
      "owner",
    );
    await due("secrets-qui-expirent");
    await runDueAutomations(db.pool, deps());
    const alert = (await listNotifications(db.pool)).find((n) => n.title.startsWith("Le secret de l'application Microsoft"));
    expect(alert).toMatchObject({ level: "warning", href: "/reglages/mails", push: true });
  });

  it("rangent les captures dictées à Siri avec Haiku", async () => {
    const capture = await captureTask(db.pool, { text: "piles fauteuils avant samedi" }, { via: "shortcut", actor: "owner" });
    await processAutomationEvents(db.pool, deps());
    expect((await getRule(db.pool, "tri-des-captures"))!.runRequestedAt).toBeInstanceOf(Date);
    ai.queue.push(
      reply.json({
        title: "Acheter des piles pour les fauteuils",
        context: "tigerstorm",
        dueOn: addDays(today, 3),
        importance: 3,
        confident: true,
      }),
    );
    await runDueAutomations(db.pool, deps());
    expect((await listRuleRuns(db.pool, { ruleId: "tri-des-captures" }))[0]).toMatchObject({ status: "ok", summary: "1 capture rangée" });
    const task = (await getTask(db.pool, capture.id))!;
    expect(task).toMatchObject({
      title: "Acheter des piles pour les fauteuils",
      contextId: "tigerstorm",
      status: "todo",
      importance: 3,
      dueOn: addDays(today, 3),
    });
    const request = ai.requests.at(-1)!.body;
    expect(request.model).toBe("claude-haiku-5-5");
    expect(request.tools).toBeUndefined();
    expect(JSON.stringify(request.messages)).toContain("<note>");
    // Une capture rangée ne repasse pas.
    const calls = ai.requests.length;
    await requestRuleRun(db.pool, "tri-des-captures", "owner");
    await runDueAutomations(db.pool, deps());
    expect(ai.requests).toHaveLength(calls);
  });
});

describe("propositions et semaine planifiée", () => {
  it("propose des créneaux ; Alex valide ou refuse, et une proposition inapplicable échoue proprement", async () => {
    for (const [title, importance] of [
      ["Préparer le budget du club", 4],
      ["Écrire au sponsor", 3],
    ] as const) {
      await createTask(db.pool, { title, importance, estimateMinutes: 90, dueOn: addDays(today, 6) }, "owner");
    }
    await due("semaine-planifiee");
    await runDueAutomations(db.pool, deps());
    const proposals = await listProposals(db.pool, { status: "proposed" });
    const plans = proposals.filter((p) => p.kind === "plan_task");
    expect(plans.length).toBeGreaterThanOrEqual(2);
    expect(plans.map((p) => p.summary).join(" ")).toContain("« Préparer le budget du club »");
    expect(plans.every((p) => p.source === "automation")).toBe(true);
    expect((await listNotifications(db.pool)).find((n) => n.title.startsWith("SYLAS propose"))).toMatchObject({ push: true });

    // Pas de calendrier Apple branché dans ce test : la validation échoue sans rien créer à moitié.
    const failed = await acceptProposal(db.pool, plans[0]!.id, "owner");
    expect(failed.status).toBe("failed");
    expect(failed.error).toBeTruthy();
    await expect(acceptProposal(db.pool, plans[0]!.id, "owner")).rejects.toMatchObject({ code: "CONFLICT" });
    const rejected = await rejectProposal(db.pool, plans[1]!.id, "owner");
    expect(rejected.status).toBe("rejected");

    const proposal = await createProposal(
      db.pool,
      {
        kind: "create_task",
        payload: { title: "Réserver la salle", dueOn: addDays(today, 4), contextId: "tigerstorm" },
        source: "assistant",
      },
      "ai",
    );
    expect(proposal.summary).toMatch(/^Créer la tâche « Réserver la salle » pour le .+ \(Tigerstorm\)$/);
    const accepted = await acceptProposal(db.pool, proposal.id, "owner", { ipAddress: "100.64.0.1" });
    expect(accepted).toMatchObject({ status: "accepted", resultItemId: expect.any(String) });
    expect((await getTask(db.pool, accepted.resultItemId!))!.title).toBe("Réserver la salle");
    expect((await listAudit(db.pool, { limit: 3 })).map((a) => a.action)).toContain("ai.proposal_accepted");
    await expect(createProposal(db.pool, { kind: "send_mail", payload: {}, source: "assistant" }, "ai")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(createProposal(db.pool, { kind: "create_task", payload: { title: "" }, source: "assistant" }, "ai")).rejects.toMatchObject(
      { code: "INVALID_INPUT" },
    );
  });
});

describe("Tester", () => {
  it("rejoue une règle à blanc sur le dernier événement qui la concerne, sans rien écrire", async () => {
    await mail({ subject: "Inscription au tournoi avant vendredi", type: "action", urgency: 3 });
    const tasks = await count(`SELECT count(*)::int AS n FROM tasks`);
    const events = await count(`SELECT count(*)::int AS n FROM events`);
    const result = await testAutomation(db.pool, deps(), "mail-vers-tache", "owner");
    expect(result).toMatchObject({ status: "ok", summary: "dernier événement concerné : créerait 1 tâche depuis le mail" });
    expect(result.details).toEqual(["« Inscription au tournoi avant vendredi »"]);
    expect(await count(`SELECT count(*)::int AS n FROM tasks`)).toBe(tasks);
    expect(await count(`SELECT count(*)::int AS n FROM events`)).toBe(events);
    expect((await listRuleRuns(db.pool, { ruleId: "mail-vers-tache" }))[0]).toMatchObject({ dryRun: true, trigger: "test" });

    const calls = ai.requests.length;
    const briefing = await testAutomation(db.pool, deps(), "briefing-du-matin", "owner");
    expect(briefing.summary).toContain("Rédigerait le briefing");
    expect(ai.requests).toHaveLength(calls);
    expect((await listAudit(db.pool, { limit: 1 }))[0]).toMatchObject({ action: "automations.rule_tested", target: "briefing-du-matin" });
  });

  it("point de fin de journée : une notification par jour sans titre de tâche, rien s'il ne reste rien, et le report d'une tâche", async () => {
    const today = localDate();
    const kept = await createTask(db.pool, { title: "Appeler le fournisseur fictif", plannedOn: today }, "owner");
    const done = await createTask(db.pool, { title: "Relire le devis fictif", plannedOn: today }, "owner");
    await setTaskStatus(db.pool, done.id, "done", "owner");
    expect((await listDayReview(db.pool, today)).filter((t) => [kept.id, done.id].includes(t.id))).toMatchObject([
      { id: kept.id, done: false },
      { id: done.id, done: true },
    ]);

    // Essai à blanc : le nombre, et rien d'écrit.
    const trial = await testAutomation(db.pool, deps(), "point-de-fin-de-journee", "owner");
    expect(trial.summary).toMatch(/tâches? d'aujourd'hui à confirmer$/);
    const before = (await listNotifications(db.pool, { limit: 200 })).filter((n) => n.href === "/#fin-de-journee").length;

    await requestRuleRun(db.pool, "point-de-fin-de-journee", "owner");
    await runDueAutomations(db.pool, deps());
    const sent = (await listNotifications(db.pool, { limit: 200 })).filter((n) => n.href === "/#fin-de-journee");
    expect(sent).toHaveLength(before + 1);
    expect(sent[0]!.title).toMatch(/^\d+ tâches? d'aujourd'hui à confirmer$/);
    expect(`${sent[0]!.title} ${sent[0]!.body}`).not.toContain("fournisseur");
    // Relancée le même jour : pas de seconde notification tant que la première n'est pas lue.
    await requestRuleRun(db.pool, "point-de-fin-de-journee", "owner");
    await runDueAutomations(db.pool, deps());
    expect((await listNotifications(db.pool, { limit: 200 })).filter((n) => n.href === "/#fin-de-journee")).toHaveLength(before + 1);

    // Reporter : le jour change ; une tâche faite ou un jour passé sont refusés.
    const moved = await moveTaskToDay(db.pool, kept.id, { date: addDays(today, 1) }, "owner");
    expect(moved).toMatchObject({ slotsRemoved: 0, task: { plannedOn: addDays(today, 1) } });
    await expect(moveTaskToDay(db.pool, done.id, { date: addDays(today, 1) }, "owner")).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(moveTaskToDay(db.pool, kept.id, { date: addDays(today, -1) }, "owner")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect((await listDayReview(db.pool, today)).some((t) => t.id === kept.id)).toBe(false);
  });
});
