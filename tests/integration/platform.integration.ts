import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit, listAudit } from "@/lib/audit/audit";
import { alertOnNewSignInAddress, describeUserAgent } from "@/lib/auth/sign-in-alerts";
import { createContext, listContexts, updateContext } from "@/lib/contexts/contexts";
import { listEvents } from "@/lib/events/events";
import { findModule } from "@/lib/modules/registry";
import { isModuleEnabled, setModuleEnabled } from "@/lib/modules/settings";
import { listNotifications, markRead, notify, unreadCount } from "@/lib/notifications/notifications";
import {
  PushError,
  deletePushDevice,
  listPushDevices,
  pushNotificationIfNeeded,
  savePushSubscription,
  sendPushToAll,
  type PushSender,
} from "@/lib/notifications/push";
import { checkBackup, checkConnectors, checkDatabase, checkRestoreTest, checkWorker, listChecks, recordChecks } from "@/lib/system/health";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Notifications et push, santé du système, interrupteurs des modules, contextes. */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("platform");
});
afterAll(async () => {
  await db?.drop();
});

const HOUR = 3_600_000;

describe("notifications", () => {
  it("n'empile pas une alerte identique tant qu'elle n'est pas lue", async () => {
    const alert = { level: "warning", title: "Disque presque plein", source: "system", dedupeKey: "system:disk:warning" } as const;
    expect(await notify(db.pool, alert)).not.toBeNull();
    expect(await notify(db.pool, alert)).toBeNull();
    expect(await unreadCount(db.pool)).toBe(1);
    await markRead(db.pool, "all");
    expect(await notify(db.pool, alert)).not.toBeNull();
    const [event] = await listEvents(db.pool, { type: "notification.created", limit: 1 });
    expect(event!.payload).toMatchObject({ level: "warning" });
  });

  it("marque comme lues les notifications choisies", async () => {
    const a = (await notify(db.pool, { level: "info", title: "A", source: "system" }))!;
    const b = (await notify(db.pool, { level: "info", title: "B", source: "system" }))!;
    expect(await markRead(db.pool, [a.id])).toBe(1);
    expect(await markRead(db.pool, [])).toBe(0);
    const unread = await listNotifications(db.pool, { unreadOnly: true });
    expect(unread.map((n) => n.id)).toContain(b.id);
    expect(unread.map((n) => n.id)).not.toContain(a.id);
  });

  it("pousse une alerte une seule fois, et jamais une simple information", async () => {
    await savePushSubscription(
      db.pool,
      { endpoint: "https://push.example.test/iphone", keys: { p256dh: "p", auth: "a" } },
      { deviceLabel: "iPhone" },
    );
    const sent: string[] = [];
    const sender: PushSender = async (_subscription, payload) => {
      sent.push(JSON.parse(payload).title);
    };
    const critical = (await notify(db.pool, { level: "critical", title: "Sauvegarde ratée", source: "system" }))!;
    const info = (await notify(db.pool, { level: "info", title: "Bonjour", source: "system" }))!;
    expect(await pushNotificationIfNeeded(db.pool, critical.id, sender)).toBe(true);
    expect(await pushNotificationIfNeeded(db.pool, critical.id, sender)).toBe(false);
    expect(await pushNotificationIfNeeded(db.pool, info.id, sender)).toBe(false);
    expect(sent).toEqual(["⚠ Sauvegarde ratée"]);
    // Sans clés VAPID, rien n'est envoyé et la notification reste à pousser.
    const later = (await notify(db.pool, { level: "warning", title: "Plus tard", source: "system" }))!;
    expect(await pushNotificationIfNeeded(db.pool, later.id, null)).toBe(false);
  });

  it("oublie les appareils désabonnés et ceux qui échouent 10 fois de suite", async () => {
    await db.pool.query(`DELETE FROM push_subscriptions`);
    for (const name of ["ok", "parti", "fragile"]) {
      await savePushSubscription(db.pool, { endpoint: `https://push.example.test/${name}`, keys: { p256dh: "p", auth: "a" } }, {});
    }
    const sender: PushSender = async ({ endpoint }) => {
      if (endpoint.endsWith("parti")) throw new PushError("410", true);
      if (endpoint.endsWith("fragile")) throw new PushError("500", false);
    };
    expect(await sendPushToAll(db.pool, { title: "Test" }, sender)).toEqual({ sent: 1, failed: 2 });
    const endpoints = async () =>
      (await db.pool.query<{ endpoint: string }>(`SELECT endpoint FROM push_subscriptions ORDER BY endpoint`)).rows.map((r) =>
        r.endpoint.split("/").pop(),
      );
    expect(await endpoints()).toEqual(["fragile", "ok"]);
    for (let i = 0; i < 9; i++) await sendPushToAll(db.pool, { title: "Test" }, sender);
    expect(await endpoints()).toEqual(["ok"]);
  });

  it("retire un appareil depuis un autre (téléphone perdu)", async () => {
    const [device] = await listPushDevices(db.pool);
    expect(await deletePushDevice(db.pool, device!.id)).toBe(true);
    expect(await deletePushDevice(db.pool, device!.id)).toBe(false);
    expect(await deletePushDevice(db.pool, "pas-un-uuid")).toBe(false);
    expect(await listPushDevices(db.pool)).toEqual([]);
  });
});

describe("connexion inhabituelle", () => {
  const signIn = (ip: string | null) => audit(db.pool, { actor: "owner", action: "auth.session_created", ipAddress: ip, details: {} });

  it("alerte quand une session s'ouvre depuis une adresse jamais vue, sauf à la première connexion", async () => {
    await signIn("100.64.0.1");
    expect(await alertOnNewSignInAddress(db.pool, "100.64.0.1", "iPhone · Safari")).toBe(false);
    await signIn("100.64.0.1");
    expect(await alertOnNewSignInAddress(db.pool, "100.64.0.1", "iPhone · Safari")).toBe(false);
    await signIn("100.64.0.2");
    expect(await alertOnNewSignInAddress(db.pool, "100.64.0.2", "Windows · Chrome")).toBe(true);
    expect(await alertOnNewSignInAddress(db.pool, null, "Navigateur")).toBe(false);
    const [alert] = await listNotifications(db.pool, { limit: 1 });
    expect(alert).toMatchObject({ level: "warning", title: "Connexion depuis un nouvel appareil", href: "/reglages/securite" });
    expect(alert!.body).toContain("Windows · Chrome · adresse 100.64.0.2");
  });

  it("décrit l'appareil à partir du navigateur", () => {
    expect(
      describeUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("iPhone · Safari");
    expect(describeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/141.0 Safari/537.36 Edg/141.0")).toBe(
      "Windows · Edge",
    );
    expect(describeUserAgent(null)).toBe("Appareil inconnu");
  });
});

describe("santé du système", () => {
  it("n'alerte qu'aux changements d'état, puis annonce le retour à la normale", async () => {
    const disk = (status: "ok" | "critical") => ({ name: "disk" as const, status, message: status === "ok" ? "40 % libre" : "3 % libre" });
    expect(await recordChecks(db.pool, [disk("ok")])).toEqual([{ name: "disk", from: "unknown", to: "ok" }]);
    const before = await unreadCount(db.pool);
    expect(await recordChecks(db.pool, [disk("critical")])).toEqual([{ name: "disk", from: "ok", to: "critical" }]);
    expect(await recordChecks(db.pool, [disk("critical")])).toEqual([]);
    expect(await unreadCount(db.pool)).toBe(before + 1);
    await recordChecks(db.pool, [disk("ok")]);
    const [restored, alert] = await listNotifications(db.pool, { limit: 2 });
    expect(restored).toMatchObject({ level: "success", title: "Espace disque : rétabli", href: "/#systeme" });
    expect(alert).toMatchObject({ level: "critical", title: "Espace disque : 3 % libre" });
    expect((await listChecks(db.pool)).find((c) => c.name === "disk")?.status).toBe("ok");
    const changes = await listEvents(db.pool, { type: "system.check_changed" });
    expect(changes.map((e) => e.payload.to)).toEqual(["ok", "critical", "ok"]);
  });

  it("surveille l'âge et le résultat des sauvegardes", async () => {
    const now = new Date();
    expect((await checkBackup(db.pool, 26, now)).status).toBe("warning");
    await db.pool.query(`INSERT INTO backup_runs (kind, status, started_at, finished_at) VALUES ('nightly', 'ok', $1, $1)`, [
      new Date(now.getTime() - 30 * HOUR),
    ]);
    expect(await checkBackup(db.pool, 26, now)).toMatchObject({ status: "critical", message: "Dernière sauvegarde réussie il y a 30 h" });
    await db.pool.query(`INSERT INTO backup_runs (kind, status, started_at, finished_at) VALUES ('nightly', 'ok', $1, $1)`, [
      new Date(now.getTime() - 2 * HOUR),
    ]);
    expect((await checkBackup(db.pool, 26, now)).status).toBe("ok");
    await db.pool.query(
      `INSERT INTO backup_runs (kind, status, started_at, finished_at, message) VALUES ('nightly', 'error', $1, $1, 'Storage Box injoignable')`,
      [now],
    );
    expect(await checkBackup(db.pool, 26, now)).toMatchObject({
      status: "critical",
      message: "Dernière sauvegarde en échec : Storage Box injoignable",
    });
  });

  it("rappelle de tester la restauration chaque trimestre", async () => {
    const now = new Date();
    expect((await checkRestoreTest(db.pool, 100, now)).status).toBe("warning");
    await db.pool.query(`INSERT INTO backup_runs (kind, status, started_at, finished_at) VALUES ('restore_test', 'ok', $1, $1)`, [
      new Date(now.getTime() - 3 * 24 * HOUR),
    ]);
    expect(await checkRestoreTest(db.pool, 100, now)).toMatchObject({ status: "ok", message: "Testée il y a 3 jours" });
    expect((await checkRestoreTest(db.pool, 2, now)).status).toBe("warning");
  });

  it("signale les connecteurs en panne, à réautoriser ou bientôt expirés", async () => {
    expect((await checkConnectors(db.pool)).status).toBe("ok");
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, status, consecutive_failures, consent_expires_at) VALUES
         ('banque', 'enable-banking', 'Banque', true, 'ok', 0, now() + interval '7 days'),
         ('gmail', 'gmail-tigerstorm', 'Gmail club', true, 'needs_auth', 1, NULL)`,
    );
    expect(await checkConnectors(db.pool)).toMatchObject({
      status: "warning",
      message: "À réautoriser : Gmail club ; consentement bientôt expiré : Banque",
    });
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, status, consecutive_failures) VALUES ('icloud', 'icloud-caldav', 'iCloud', true, 'error', 3)`,
    );
    expect(await checkConnectors(db.pool)).toMatchObject({ status: "critical", message: "En panne : iCloud" });
    await db.pool.query(`UPDATE connectors SET enabled = false`);
    expect((await checkConnectors(db.pool)).status).toBe("ok");
  });

  it("voit un worker arrêté, et une base joignable", async () => {
    const now = new Date();
    expect((await checkWorker(db.pool, 180, now)).status).toBe("critical");
    await db.pool.query(`INSERT INTO worker_heartbeats (worker, started_at, beat_at) VALUES ('worker@test', $1, $1)`, [
      new Date(now.getTime() - 60_000),
    ]);
    expect((await checkWorker(db.pool, 180, now)).status).toBe("ok");
    expect(await checkWorker(db.pool, 30, now)).toMatchObject({ status: "critical", message: "Silencieux depuis 1 min" });
    expect((await checkDatabase(db.pool)).status).toBe("ok");
  });
});

describe("modules et contextes", () => {
  it("refuse de couper le socle ou d'activer un module pas encore livré", async () => {
    await expect(setModuleEnabled(db.pool, "socle", false, "owner")).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Catalogue fourni par le test : il ne dépend pas de l'ordre de livraison des lots.
    const notYet = [{ ...findModule("voyages")!, status: "à venir" as const }];
    await expect(setModuleEnabled(db.pool, "voyages", true, "owner", notYet)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(setModuleEnabled(db.pool, "inconnu", true, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await isModuleEnabled(db.pool, "socle")).toBe(true);
  });

  it("coupe un module livré, avec un événement et une trace d'audit", async () => {
    const catalog = [{ ...findModule("agenda")!, status: "livré" as const }];
    await setModuleEnabled(db.pool, "agenda", false, "owner", catalog);
    expect((await db.pool.query(`SELECT enabled FROM module_settings WHERE module_id = 'agenda'`)).rows[0]).toEqual({ enabled: false });
    const [event] = await listEvents(db.pool, { type: "module.toggled", limit: 1 });
    expect(event!.payload).toEqual({ moduleId: "agenda", enabled: false });
    const [entry] = await listAudit(db.pool, { limit: 1 });
    expect(entry).toMatchObject({ action: "settings.module_toggled", target: "agenda", details: { enabled: false } });
  });

  it("part des 7 contextes du plan directeur, plus les casquettes du 17/12 (Sport, Foyer, sous-casquettes de Perso)", async () => {
    expect((await listContexts(db.pool)).map((c) => c.id)).toEqual([
      "perso",
      "couple",
      "famille",
      "amis",
      "vacances",
      "foyer",
      "tigerstorm",
      "powerchair-manager",
      "pret",
      "volte",
      "homestead",
      "sante",
      "sport",
    ]);
  });

  it("ajoute, modifie, archive et restaure un contexte", async () => {
    const created = await createContext(db.pool, { id: "streameo", label: "Streameo", color: "#22D3EE" }, "owner");
    // Après Sport (75), la dernière casquette semée.
    expect(created.position).toBe(85);
    await expect(createContext(db.pool, { id: "streameo", label: "Doublon", color: "#22D3EE" }, "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(createContext(db.pool, { id: "Pas Bon", label: "X", color: "#22D3EE" }, "owner")).rejects.toThrow();
    const updated = await updateContext(db.pool, "streameo", { label: "Streameo (vidéo)", color: "#0EA5E9" }, "owner");
    expect(updated).toMatchObject({ label: "Streameo (vidéo)", color: "#0EA5E9" });
    await updateContext(db.pool, "streameo", { archived: true }, "owner");
    expect((await listContexts(db.pool)).some((c) => c.id === "streameo")).toBe(false);
    expect((await listContexts(db.pool, { includeArchived: true })).some((c) => c.id === "streameo")).toBe(true);
    await updateContext(db.pool, "streameo", { archived: false }, "owner");
    expect((await listContexts(db.pool)).some((c) => c.id === "streameo")).toBe(true);
    await expect(updateContext(db.pool, "inconnu", { label: "X" }, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    const actions = (await listAudit(db.pool, { limit: 5 })).map((a) => a.action);
    expect(actions).toContain("settings.context_created");
    expect(actions).toContain("settings.context_updated");
  });
});
