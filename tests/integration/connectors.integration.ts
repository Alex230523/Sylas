import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { createLogger } from "@/lib/logger";
import { runConnectorSync } from "@/connectors/runner";
import { dueConnectors, getConnector, listRuns, readSecrets, requestSync, saveConnector, setConnectorEnabled } from "@/connectors/store";
import { ConnectorAuthError, type ConnectorDefinition, type SyncContext } from "@/connectors/types";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Cadre des connecteurs (ADR 0006), avec un faux connecteur d'agenda : secrets
 * chiffrés, import sans doublon, tout ou rien, pannes répétées, réautorisation,
 * verrou contre les synchronisations simultanées.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});

type Config = { calendar: string };
type Secrets = { token: string };
type Behaviour = (context: SyncContext<Config, Secrets>) => Promise<{ cursor?: string | null }>;
let behaviour: Behaviour = async () => ({});

const fake: ConnectorDefinition<Config, Secrets> = {
  kind: "fake-calendar",
  label: "Agenda de test",
  description: "Connecteur factice des tests d'intégration",
  configSchema: z.object({ calendar: z.string() }),
  secretsSchema: z.object({ token: z.string() }),
  defaultIntervalMinutes: 15,
  sync: (context) => behaviour(context),
};

const events = [
  { externalId: "evt-1", kind: "event" as const, title: "Entraînement mardi" },
  { externalId: "evt-2", kind: "event" as const, title: "Match samedi" },
];

async function sync(id = "agenda-test", timeoutMs?: number) {
  return runConnectorSync(db.pool, keyring, (await getConnector(db.pool, id))!, fake, logger, "schedule", timeoutMs);
}

beforeAll(async () => {
  db = await createTestDatabase("connectors");
});
afterAll(async () => {
  await db?.drop();
});
beforeEach(async () => {
  behaviour = async () => ({});
  await saveConnector(db.pool, keyring, {
    id: "agenda-test",
    kind: "fake-calendar",
    label: "Agenda de test",
    contextId: "tigerstorm",
    config: { calendar: "club" },
    secrets: { token: "jeton-très-secret" },
  });
  // Un connecteur enregistré reste coupé tant qu'Alex ne l'active pas (migration 0006).
  await setConnectorEnabled(db.pool, "agenda-test", true, "owner");
});

describe("secrets des connecteurs", () => {
  it("créent un connecteur coupé : il ne tourne qu'une fois activé", async () => {
    const created = await saveConnector(db.pool, keyring, { id: "nouveau", kind: "fake-calendar", label: "Nouveau" });
    expect(created).toMatchObject({ enabled: false, status: "never", has_secrets: false });
    expect((await dueConnectors(db.pool)).map((c) => c.id)).not.toContain("nouveau");
    await db.pool.query(`DELETE FROM connectors WHERE id = 'nouveau'`);
  });

  it("sont chiffrés en base et ne se déchiffrent que pour leur connecteur", async () => {
    const raw = (await db.pool.query<{ secrets_encrypted: string }>(`SELECT secrets_encrypted FROM connectors WHERE id = 'agenda-test'`))
      .rows[0]!;
    expect(raw.secrets_encrypted).toMatch(/^v1\.test\./);
    expect(raw.secrets_encrypted).not.toContain("secret");
    expect(await readSecrets(db.pool, keyring, "agenda-test")).toEqual({ token: "jeton-très-secret" });
    // Copier le chiffré sur un autre connecteur ne permet pas de le lire.
    await saveConnector(db.pool, keyring, { id: "copie", kind: "fake-calendar", label: "Copie" });
    await db.pool.query(`UPDATE connectors SET secrets_encrypted = $1 WHERE id = 'copie'`, [raw.secrets_encrypted]);
    await expect(readSecrets(db.pool, keyring, "copie")).rejects.toThrow(/refusé/);
    await db.pool.query(`DELETE FROM connectors WHERE id = 'copie'`);
  });

  it("restent en place quand on modifie les réglages sans les renvoyer", async () => {
    await saveConnector(db.pool, keyring, {
      id: "agenda-test",
      kind: "fake-calendar",
      label: "Agenda renommé",
      config: { calendar: "club" },
    });
    expect(await readSecrets(db.pool, keyring, "agenda-test")).toEqual({ token: "jeton-très-secret" });
  });
});

describe("synchronisation", () => {
  it("importe les éléments, mémorise la position et ne crée aucun doublon au passage suivant", async () => {
    const cursors: (string | null)[] = [];
    behaviour = async (context) => {
      cursors.push(context.cursor);
      expect(context.secrets.token).toBe("jeton-très-secret");
      for (const event of events) await context.upsertItem(event);
      return { cursor: "position-1" };
    };
    expect(await sync()).toEqual({ status: "ok", created: 2, updated: 0 });
    expect(await sync()).toEqual({ status: "ok", created: 0, updated: 0 });
    expect(cursors).toEqual([null, "position-1"]);
    const connector = (await getConnector(db.pool, "agenda-test"))!;
    expect(connector).toMatchObject({ status: "ok", cursor: "position-1", consecutive_failures: 0, last_error: null });
    const items = (await db.pool.query(`SELECT title, source, context_id FROM items WHERE source = 'agenda-test' ORDER BY title`)).rows;
    expect(items).toEqual([
      { title: "Entraînement mardi", source: "agenda-test", context_id: "tigerstorm" },
      { title: "Match samedi", source: "agenda-test", context_id: "tigerstorm" },
    ]);
    const [run] = await listRuns(db.pool, "agenda-test", 1);
    expect(run).toMatchObject({ status: "ok", trigger: "schedule", items_created: 0, items_updated: 0 });
    const [event] = await listEvents(db.pool, { type: "connector.sync_succeeded", limit: 1 });
    expect(event).toMatchObject({ actor: "connector:agenda-test", payload: { connectorId: "agenda-test" } });
  });

  it("n'importe rien à moitié : une erreur annule tout et compte l'échec", async () => {
    behaviour = async (context) => {
      await context.upsertItem({ externalId: "evt-moitie", kind: "event", title: "À moitié importé" });
      throw new Error("Serveur CalDAV indisponible (HTTP 503)");
    };
    expect(await sync()).toEqual({ status: "error", error: "Serveur CalDAV indisponible (HTTP 503)" });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM items WHERE external_id = 'evt-moitie'`)).rows[0]).toEqual({ n: 0 });
    const connector = (await getConnector(db.pool, "agenda-test"))!;
    expect(connector).toMatchObject({ status: "error", last_error: "Serveur CalDAV indisponible (HTTP 503)" });
    expect(connector.consecutive_failures).toBeGreaterThanOrEqual(1);
    const [event] = await listEvents(db.pool, { type: "connector.sync_failed", limit: 1 });
    expect(event!.payload).toMatchObject({ connectorId: "agenda-test", error: "Serveur CalDAV indisponible (HTTP 503)" });
    expect((await listRuns(db.pool, "agenda-test", 1))[0]).toMatchObject({ status: "error" });
  });

  it("passe « à réautoriser » quand la source refuse l'accès", async () => {
    behaviour = async () => {
      throw new ConnectorAuthError("mot de passe d'application révoqué");
    };
    await sync();
    expect((await getConnector(db.pool, "agenda-test"))!.status).toBe("needs_auth");
  });

  it("refuse des réglages invalides sans appeler la source", async () => {
    let called = false;
    behaviour = async () => {
      called = true;
      return {};
    };
    await db.pool.query(`UPDATE connectors SET config = '{"calendrier": 1}' WHERE id = 'agenda-test'`);
    expect((await sync()).status).toBe("error");
    expect(called).toBe(false);
  });

  it("abandonne une synchronisation trop longue", async () => {
    behaviour = (context) =>
      new Promise((_resolve, reject) => context.signal.addEventListener("abort", () => reject(context.signal.reason as Error)));
    expect(await sync("agenda-test", 50)).toEqual({ status: "error", error: "délai dépassé" });
  });

  it("ne lance jamais deux synchronisations du même connecteur en même temps", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let started!: () => void;
    const running = new Promise<void>((resolve) => (started = resolve));
    behaviour = async () => {
      started();
      await gate;
      return {};
    };
    const first = sync();
    await running;
    expect(await sync()).toEqual({ status: "skipped", reason: "synchronisation déjà en cours" });
    release();
    expect((await first).status).toBe("ok");
  });
});

describe("planification", () => {
  it("synchronise les connecteurs dus ou demandés, jamais ceux qui sont coupés", async () => {
    await db.pool.query(`UPDATE connectors SET last_sync_at = now(), sync_requested_at = NULL WHERE id = 'agenda-test'`);
    expect((await dueConnectors(db.pool)).map((c) => c.id)).not.toContain("agenda-test");
    await requestSync(db.pool, "agenda-test", "owner");
    expect((await dueConnectors(db.pool)).map((c) => c.id)).toContain("agenda-test");
    const later = new Date(Date.now() + 16 * 60_000);
    await db.pool.query(`UPDATE connectors SET sync_requested_at = NULL WHERE id = 'agenda-test'`);
    expect((await dueConnectors(db.pool, later)).map((c) => c.id)).toContain("agenda-test");
    await setConnectorEnabled(db.pool, "agenda-test", false, "owner");
    expect((await dueConnectors(db.pool, later)).map((c) => c.id)).not.toContain("agenda-test");
    await expect(requestSync(db.pool, "agenda-test", "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await setConnectorEnabled(db.pool, "agenda-test", true, "owner");
  });
});
