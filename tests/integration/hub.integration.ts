import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { listEvents } from "@/lib/events/events";
import { createLogger } from "@/lib/logger";
import { listNotifications } from "@/lib/notifications/notifications";
import { addDays, localDate } from "@/lib/time";
import { setApiKey } from "@/ai/settings";
import { connectApp, connectGithub, GITHUB_CONNECTOR_ID } from "@/connectors/hub-accounts";
import { githubConnector } from "@/connectors/github";
import { sylasContractConnector } from "@/connectors/sylas-contract";
import { runConnectorPush, runConnectorSync } from "@/connectors/runner";
import { getConnector } from "@/connectors/store";
import { requestTaskClose } from "@/domains/hub/close";
import { hubCounts, hubUrgency, listGithubActivity, listHubApps, listHubEntries } from "@/domains/hub/hub";
import { createHubWeekly } from "@/domains/hub/weekly";
import { metricHistory } from "@/domains/business/business";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";
import { FakeContractApp, FakeGithub } from "../support/fake-app";

/**
 * Méga hub (ADR 0021) contre une fausse application qui implémente le contrat
 * SYLAS v1.0 et un faux GitHub : branchement, lecture par pages et par
 * changements, fermeture validée sans jamais fermer deux fois, échecs,
 * activité GitHub, point hebdo.
 */
let db: TestDatabase;
let app: FakeContractApp;
let gh: FakeGithub;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const today = localDate();
const definition = () => sylasContractConnector({ sleep: async () => {} });
const aiDeps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });

async function sync(id = "app-pret") {
  return runConnectorSync(db.pool, keyring, (await getConnector(db.pool, id))!, definition(), logger, "manual");
}
async function push(id = "app-pret") {
  return runConnectorPush(db.pool, keyring, (await getConnector(db.pool, id))!, definition(), logger);
}
async function taskItem(remoteId: string): Promise<string> {
  return (await db.pool.query<{ item_id: string }>(`SELECT item_id FROM hub_tasks WHERE remote_id = $1`, [remoteId])).rows[0]!.item_id;
}

beforeAll(async () => {
  db = await createTestDatabase("hub");
  app = await new FakeContractApp().start();
  gh = await new FakeGithub().start();
  ai = await new FakeAnthropic().start();
  await setApiKey(db.pool, keyring, ai.apiKey, "owner");
  app.pageSize = 2;
  app.addTask({ id: "T-1", title: "Valider les statuts de l'unité", priority: "urgent", dueOn: addDays(today, -1) });
  app.addTask({ id: "T-2", title: "Préparer la facture annuelle", priority: "normal", dueOn: addDays(today, 10) });
  app.addTask({ id: "T-3", title: "Relire la traduction", priority: "low" });
  app.addTask({ id: "T-4", title: "Ancienne tâche", status: "done" });
  app.addRequest({ id: "R-1", subject: "Accès bloqué au compte", priority: "urgent", summary: "Ne peut plus se connecter" });
  app.addRequest({ id: "R-2", subject: "Idée : export PDF", priority: "low" });
  app.metrics = [
    { key: "units.active", label: "Unités actives", value: 42, unit: null, period: "ce mois-ci", trend: "up" },
    { key: "revenue", label: "Revenus", value: 1234.5, unit: "€", period: "ce mois-ci", trend: "flat" },
  ];
});

afterAll(async () => {
  await app?.stop();
  await gh?.stop();
  await ai?.stop();
  await db?.drop();
});

describe("branchement d'une application", () => {
  it("refuse une clé que l'application ne reconnaît pas, sans rien enregistrer", async () => {
    const wrongKey = `sylas_app_${"Z".repeat(43)}`;
    await expect(connectApp(db.pool, keyring, { baseUrl: app.url, apiKey: wrongKey }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
      message: "clé refusée par l'application",
    });
    await expect(connectApp(db.pool, keyring, { baseUrl: app.url, apiKey: "pas-une-cle" }, "owner")).rejects.toThrow();
    expect(await getConnector(db.pool, "app-pret")).toBeUndefined();
  });

  it("enregistre l'application avec ce qu'elle annonce, sans jamais auditer la clé", async () => {
    const result = await connectApp(db.pool, keyring, { baseUrl: `${app.url}/`, apiKey: app.apiKey }, "owner", { ipAddress: "100.64.0.1" });
    expect(result).toEqual({ connectorId: "app-pret", appName: "Prêt" });
    const connector = (await getConnector(db.pool, "app-pret"))!;
    expect(connector).toMatchObject({ kind: "sylas-contract", label: "Prêt", context_id: "pret", enabled: true, sync_interval_minutes: 5 });
    expect(connector.config).toMatchObject({
      baseUrl: app.url,
      appId: "pret",
      capabilities: ["tasks", "requests", "metrics", "close_task"],
    });
    expect(JSON.stringify(connector)).not.toContain(app.apiKey);
    const [entry] = await listAudit(db.pool, { limit: 1 });
    expect(entry).toMatchObject({ action: "hub.app_connected", target: "app-pret" });
    expect(JSON.stringify(entry)).not.toContain(app.apiKey);
  });
});

describe("synchronisation par le contrat SYLAS", () => {
  it("importe tâches, demandes et indicateurs, page par page", async () => {
    const outcome = await sync();
    expect(outcome).toMatchObject({ status: "ok", created: 6 });
    // Pages de deux : le curseur de l'application est suivi jusqu'au bout.
    expect(app.calls.filter((c) => c.startsWith("GET /api/sylas/v1/tasks"))).toHaveLength(2);
    expect(app.calls.some((c) => c.includes("cursor=2"))).toBe(true);

    const entries = await listHubEntries(db.pool, {}, today);
    expect(entries.map((e) => e.title)).toEqual([
      "Valider les statuts de l'unité",
      "Accès bloqué au compte",
      "Préparer la facture annuelle",
      "Idée : export PDF",
      "Relire la traduction",
    ]);
    expect(entries[0]).toMatchObject({ kind: "task", app: "pret", appLabel: "Prêt", priority: "urgent", urgency: 15 });
    expect(entries[1]).toMatchObject({ kind: "request", requester: "Camille Exemple", origin: "app", status: "new" });
    expect((await listHubEntries(db.pool, { view: "demandes" }, today)).map((e) => e.kind)).toEqual(["request", "request"]);

    expect(await hubCounts(db.pool, today)).toEqual({ openTasks: 3, urgentTasks: 1, overdueTasks: 1, openRequests: 2, newRequests: 2 });
    const [hubApp] = await listHubApps(db.pool);
    expect(hubApp).toMatchObject({ appId: "pret", openTasks: 3, openRequests: 2, appUrl: "https://pret.example.test" });
    expect(hubApp!.metrics).toEqual([
      { key: "units.active", label: "Unités actives", value: 42, unit: null, period: "ce mois-ci", trend: "up" },
      { key: "revenue", label: "Revenus", value: 1234.5, unit: "€", period: "ce mois-ci", trend: "flat" },
    ]);

    const notifications = (await listNotifications(db.pool)).filter((n) => n.source === "connector:app-pret");
    expect(notifications.map((n) => n.level).sort()).toEqual(["info", "warning"]);
    expect(await listEvents(db.pool, { type: "hub.request_received", limit: 10 })).toHaveLength(2);
  });

  it("ne relit ensuite que ce qui a changé, sans doublon", async () => {
    app.calls.length = 0;
    app.updateTask("T-3", { status: "in_progress", priority: "high" });
    app.updateTask("T-2", { status: "cancelled" });
    app.addRequest({ id: "R-3", subject: "Question sur la cotisation" });
    app.metrics = [{ key: "units.active", label: "Unités actives", value: 43, unit: null, period: "ce mois-ci", trend: "up" }];
    const outcome = await sync();
    expect(outcome).toMatchObject({ status: "ok", created: 1, updated: 2 });
    expect(app.calls.find((c) => c.startsWith("GET /api/sylas/v1/tasks"))).toContain("updatedSince=");
    const titles = (await listHubEntries(db.pool, {}, today)).map((e) => e.title);
    expect(titles).toHaveLength(5);
    expect(titles).not.toContain("Préparer la facture annuelle");
    expect(titles).toContain("Question sur la cotisation");
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM items WHERE source = 'app-pret'`)).rows[0]).toEqual({ n: 7 });
    expect((await listHubApps(db.pool))[0]!.metrics.map((m) => m.key)).toEqual(["units.active"]);
    // Lot 14B : une valeur par jour est gardée, la dernière l'emporte (l'évolution des fenêtres de projet).
    const history = await metricHistory(db.pool, ["app-pret"], addDays(localDate(), -1));
    expect(history.get("app-pret:units.active")).toEqual([{ day: localDate(), value: 43 }]);
  });

  it("rattrape une modification validée en retard, datée avant la lecture précédente", async () => {
    // Transaction longue dans l'application : la demande change, mais sa date est
    // antérieure à la plus récente que SYLAS a déjà lue.
    const latest = Math.max(...[...app.requests.values()].map((r) => Date.parse(r.updatedAt)));
    app.requests.set("R-2", { ...app.requests.get("R-2")!, status: "open", updatedAt: new Date(latest - 3 * 60_000).toISOString() });
    const outcome = await sync();
    expect(outcome).toMatchObject({ status: "ok", created: 0, updated: 1 });
    const entry = (await listHubEntries(db.pool, {}, today)).find((e) => e.title === "Idée : export PDF");
    expect(entry).toMatchObject({ status: "open" });
  });

  it("signale une adresse qui répond pour une autre application", async () => {
    app.appId = "volte";
    const outcome = await sync();
    app.appId = "pret";
    expect(outcome.status).toBe("error");
    expect((await getConnector(db.pool, "app-pret"))!.last_error).toContain("une autre application (volte)");
    expect((await sync()).status).toBe("ok");
  });
});

describe("fermer une tâche dans l'application", () => {
  it("attend la validation d'Alex, puis ferme une seule fois même si la réponse se perd", async () => {
    const itemId = await taskItem("T-1");
    await requestTaskClose(db.pool, itemId, "owner", { ipAddress: "100.64.0.1" });
    // Deuxième clic : aucune deuxième demande.
    await requestTaskClose(db.pool, itemId, "owner");
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM hub_outbox WHERE item_id = $1`, [itemId])).rows[0]).toEqual({ n: 1 });
    expect((await listHubEntries(db.pool, {}, today)).find((e) => e.itemId === itemId)?.closeRequested).toBe(true);
    const [audited] = await listAudit(db.pool, { limit: 1 });
    expect(audited).toMatchObject({ action: "hub.task_close_requested", target: itemId });

    // L'application ferme la tâche mais la réponse se perd : le nouvel essai porte la même clé d'idempotence.
    app.loseNextCloseResponse = true;
    const outcome = await push();
    expect(outcome).toMatchObject({ status: "ok", pushed: 1 });
    expect(app.closures).toHaveLength(1);
    const closes = app.calls.filter((c) => c.startsWith("POST"));
    expect(closes).toHaveLength(2);
    const row = (await db.pool.query(`SELECT status FROM hub_tasks WHERE item_id = $1`, [itemId])).rows[0];
    expect(row).toEqual({ status: "done" });
    expect(await listEvents(db.pool, { type: "hub.task_closed", limit: 5 })).toHaveLength(1);
    expect((await listHubEntries(db.pool, {}, today)).map((e) => e.itemId)).not.toContain(itemId);
    await expect(requestTaskClose(db.pool, itemId, "owner")).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("refuse si l'application ne sait pas fermer, et prévient après cinq échecs", async () => {
    const itemId = await taskItem("T-3");
    const canClose = async () => (await listHubEntries(db.pool, {}, today)).find((e) => e.itemId === itemId)?.canClose;
    expect(await canClose()).toBe(true);
    await db.pool.query(`UPDATE connectors SET config = jsonb_set(config, '{capabilities}', '["tasks","requests"]') WHERE id = 'app-pret'`);
    // Le bouton « Fermer dans l'app » disparaît, et la demande est refusée.
    expect(await canClose()).toBe(false);
    await expect(requestTaskClose(db.pool, itemId, "owner")).rejects.toMatchObject({ code: "CONFLICT" });
    await db.pool.query(
      `UPDATE connectors SET config = jsonb_set(config, '{capabilities}', '["tasks","requests","metrics","close_task"]') WHERE id = 'app-pret'`,
    );
    await requestTaskClose(db.pool, itemId, "owner");
    app.closeUnavailable = true;
    for (let attempt = 1; attempt <= 5; attempt++) {
      await db.pool.query(`UPDATE hub_outbox SET next_attempt_at = now() WHERE item_id = $1 AND status = 'pending'`, [itemId]);
      expect(await push()).toMatchObject({ status: "ok", pushed: 0 });
    }
    app.closeUnavailable = false;
    const outbox = (await db.pool.query(`SELECT status, attempts FROM hub_outbox WHERE item_id = $1`, [itemId])).rows[0];
    expect(outbox).toEqual({ status: "failed", attempts: 5 });
    const task = (await db.pool.query(`SELECT status, close_requested_at FROM hub_tasks WHERE item_id = $1`, [itemId])).rows[0];
    expect(task).toEqual({ status: "in_progress", close_requested_at: null });
    expect((await listNotifications(db.pool)).map((n) => n.title)).toContain("Tâche non fermée dans l'application");
    expect(await listEvents(db.pool, { type: "hub.task_close_failed", limit: 5 })).toHaveLength(1);
    // Alex peut redemander : une nouvelle demande part.
    await requestTaskClose(db.pool, itemId, "owner");
    expect((await push()).status).toBe("ok");
    expect(app.closures.map((c) => c.taskId)).toEqual(["T-1", "T-3"]);
  });
});

describe("urgence du hub", () => {
  it("pèse la priorité par la proximité de l'échéance", () => {
    expect(hubUrgency({ priority: "urgent", dueOn: "2026-11-01", kind: "task", status: "open" }, "2026-11-02")).toBe(15);
    expect(hubUrgency({ priority: "normal", dueOn: "2026-11-02", kind: "task", status: "open" }, "2026-11-02")).toBe(5);
    expect(hubUrgency({ priority: "high", dueOn: null, kind: "request", status: "new" }, "2026-11-02")).toBe(5.3);
    expect(hubUrgency({ priority: "low", dueOn: "2026-12-30", kind: "task", status: "open" }, "2026-11-02")).toBe(1);
  });
});

describe("GitHub", () => {
  const recent = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

  it("vérifie le jeton et chaque dépôt avant d'enregistrer", async () => {
    gh.repos.set("alex/sylas", {
      commits: [
        { sha: "a1", message: "mails : tri par l'IA\n\ndétails", date: recent(0.5), login: "alex" },
        { sha: "a0", message: "socle", date: recent(3), login: "alex" },
      ],
      pulls: [
        { number: 12, title: "Lot 01", state: "closed", merged: true, updated: recent(2) },
        { number: 14, title: "Lot 02", state: "open", merged: false, updated: recent(0.6) },
      ],
      issues: [
        { number: 20, title: "Bug d'affichage", state: "open", updated: recent(0.7) },
        { number: 14, title: "Lot 02", state: "open", updated: recent(0.6), isPull: true },
      ],
      releases: [
        { id: 1, tag: "v0.1.0", published: recent(4) },
        { id: 2, tag: "v0.2.0-brouillon", published: null },
      ],
      failures: [{ id: 99, name: "CI", branch: "lot-02", created: recent(0.8) }],
    });
    const deps = { baseUrl: gh.url };
    await expect(
      connectGithub(db.pool, keyring, { token: "github_pat_mauvais_jeton_0000", repos: ["alex/sylas"] }, "owner", {}, deps),
    ).rejects.toMatchObject({
      message: "jeton GitHub refusé",
    });
    await expect(
      connectGithub(db.pool, keyring, { token: gh.token, repos: ["alex/sylas", "alex/inconnu"] }, "owner", {}, deps),
    ).rejects.toMatchObject({
      message: "dépôt introuvable ou non autorisé pour ce jeton : alex/inconnu",
    });
    expect(await getConnector(db.pool, GITHUB_CONNECTOR_ID)).toBeUndefined();
    expect(await connectGithub(db.pool, keyring, { token: gh.token, repos: ["alex/sylas", "alex/sylas"] }, "owner", {}, deps)).toEqual({
      repos: 1,
    });
  });

  it("lit l'activité en lecture seule et oublie ce qui a plus de 60 jours", async () => {
    await db.pool.query(
      `INSERT INTO github_activity (connector_id, repo, kind, remote_id, title, url, occurred_at)
       VALUES ('github', 'alex/sylas', 'commit', 'vieux', 'Vieux commit', 'https://github.com/alex/sylas/commit/vieux', now() - interval '90 days')`,
    );
    const outcome = await runConnectorSync(
      db.pool,
      keyring,
      (await getConnector(db.pool, GITHUB_CONNECTOR_ID))!,
      githubConnector({ baseUrl: gh.url }),
      logger,
      "manual",
    );
    expect(outcome).toMatchObject({ status: "ok", created: 7 });
    const activity = await listGithubActivity(db.pool);
    expect(activity.map((a) => `${a.kind}:${a.title}`)).toEqual([
      "commit:mails : tri par l'IA",
      "pull_request:#14 Lot 02",
      "issue:#20 Bug d'affichage",
      "workflow_failure:CI en échec (lot-02)",
      "pull_request:#12 Lot 01",
      "commit:socle",
      "release:v0.1.0",
    ]);
    expect(activity.find((a) => a.title === "#12 Lot 01")?.state).toBe("merged");
    expect(gh.calls.every((c) => !c.includes("POST"))).toBe(true);
  });
});

describe("point hebdo du méga hub", () => {
  it("rédige le point du lundi sans outil, une seule fois par semaine", async () => {
    ai.queue.push(reply.text("Semaine chargée pour Prêt : une demande urgente à traiter."));
    const first = await createHubWeekly(db.pool, aiDeps(), { actor: "automation:point-hebdo-hub" });
    expect(first.created).toBe(true);
    expect(first.briefing?.content).toBe("Semaine chargée pour Prêt : une demande urgente à traiter.");
    const request = ai.requests.at(-1)!.body;
    expect(request.tools).toBeUndefined();
    const prompt = JSON.stringify(request.messages);
    expect(prompt).toContain("<donnees_externes>");
    expect(prompt).toContain("alex/sylas");
    expect((await listNotifications(db.pool)).map((n) => n.title)).toContain("Le point hebdo du méga hub est prêt");
    const again = await createHubWeekly(db.pool, aiDeps(), { actor: "automation:point-hebdo-hub" });
    expect(again).toMatchObject({ created: false });
    expect(ai.requests).toHaveLength(1);
  });
});
