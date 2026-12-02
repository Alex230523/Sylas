import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit, listAudit } from "@/lib/audit/audit";
import { consumeEvents, drainEvents, type ConsumedEvent } from "@/lib/events/consume";
import { emitEvent, listEvents } from "@/lib/events/events";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Journal d'événements (lecture dans l'ordre et sans trou, réveil du worker,
 * événements immuables) et journal d'audit en ajout seul (ADR 0005).
 */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("journal");
});
afterAll(async () => {
  await db?.drop();
});

const toggled = (moduleId: string) => ({ type: "module.toggled" as const, actor: "owner" as const, payload: { moduleId, enabled: true } });

describe("journal d'événements", () => {
  it("ne saute jamais un événement écrit par une transaction lente", async () => {
    const slow = await db.pool.connect();
    const fast = await db.pool.connect();
    const seen: string[] = [];
    const handler = async (event: ConsumedEvent) => {
      seen.push(String(event.payload.moduleId));
    };
    try {
      await slow.query("BEGIN");
      const slowId = await emitEvent(slow, toggled("lente"));
      await fast.query("BEGIN");
      const fastId = await emitEvent(fast, toggled("rapide"));
      await fast.query("COMMIT");
      // L'événement « rapide » a un numéro plus grand et il est déjà validé…
      expect(BigInt(fastId)).toBeGreaterThan(BigInt(slowId));
      // … mais un curseur « id > dernier lu » sauterait « lente » pour toujours.
      // Le consommateur attend donc que la transaction lente se termine.
      expect(await consumeEvents(db.pool, "test.ordre", handler)).toBe(0);
      await slow.query("COMMIT");
      await drainEvents(db.pool, "test.ordre", handler);
      expect(seen).toEqual(["lente", "rapide"]);
      // Le curseur a avancé : relire ne rejoue rien.
      expect(await consumeEvents(db.pool, "test.ordre", handler)).toBe(0);
    } finally {
      await slow.query("ROLLBACK").catch(() => {});
      slow.release();
      fast.release();
    }
  });

  it("ne fait pas avancer le curseur si le traitement échoue (au moins une fois)", async () => {
    await emitEvent(db.pool, toggled("fragile"));
    let attempts = 0;
    const failing = async () => {
      attempts++;
      throw new Error("panne du consommateur");
    };
    await expect(drainEvents(db.pool, "test.reprise", failing)).rejects.toThrow("panne du consommateur");
    const seen: string[] = [];
    await drainEvents(db.pool, "test.reprise", async (event) => {
      seen.push(String(event.payload.moduleId));
    });
    expect(attempts).toBe(1);
    expect(seen).toContain("fragile");
  });

  it("lit chaque événement une fois, dans l'ordre numérique, par petits lots", async () => {
    // Régression : un tri sur l'identifiant converti en texte rangeait « 10 » avant « 9 »
    // et faisait relire (ou sauter) des événements d'un lot à l'autre.
    const ids: string[] = [];
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      for (let i = 0; i < 23; i++) ids.push(await emitEvent(client, toggled(`lot-${i}`)));
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    const seen: string[] = [];
    await drainEvents(
      db.pool,
      "test.lots",
      async (event) => {
        if (String(event.payload.moduleId).startsWith("lot-")) seen.push(event.id);
      },
      4,
    );
    expect(seen).toEqual(ids);
  });

  it("réveille les écouteurs LISTEN/NOTIFY au COMMIT", async () => {
    const listener = new pg.Client({ connectionString: db.url });
    await listener.connect();
    try {
      await listener.query("LISTEN sylas_events");
      const received = new Promise<string>((resolve) => listener.once("notification", (n) => resolve(n.channel)));
      await emitEvent(db.pool, toggled("reveil"));
      await expect(received).resolves.toBe("sylas_events");
    } finally {
      await listener.end();
    }
  });

  it("refuse de réécrire un événement et une charge utile invalide", async () => {
    const id = await emitEvent(db.pool, toggled("immuable"));
    await expect(db.pool.query(`UPDATE events SET payload = '{}' WHERE id = $1`, [id])).rejects.toThrow(/ne se modifie pas/);
    await expect(
      emitEvent(db.pool, { type: "module.toggled", actor: "owner", payload: { moduleId: "", enabled: true } }),
    ).rejects.toThrow();
    await expect(db.pool.query(`INSERT INTO events (type, actor) VALUES ('item.created', 'pirate')`)).rejects.toThrow(/events_actor_check/);
  });

  it("liste les événements récents d'abord, filtrables par type", async () => {
    const events = await listEvents(db.pool, { type: "module.toggled", limit: 2 });
    expect(events).toHaveLength(2);
    expect(BigInt(events[0]!.id)).toBeGreaterThan(BigInt(events[1]!.id));
    const older = await listEvents(db.pool, { type: "module.toggled", beforeId: events[1]!.id });
    expect(older.every((e) => BigInt(e.id) < BigInt(events[1]!.id))).toBe(true);
  });
});

describe("journal d'audit", () => {
  it("garde chaque action et refuse UPDATE, DELETE et TRUNCATE", async () => {
    await audit(db.pool, {
      actor: "owner",
      action: "settings.module_toggled",
      target: "agenda",
      details: { enabled: false },
      ipAddress: "100.64.0.7",
      userAgent: "x".repeat(500),
    });
    const [entry] = await listAudit(db.pool, { limit: 1 });
    expect(entry).toMatchObject({ actor: "owner", action: "settings.module_toggled", target: "agenda", ip_address: "100.64.0.7" });
    expect(entry!.user_agent).toHaveLength(300);
    await expect(db.pool.query(`UPDATE audit_log SET actor = 'system'`)).rejects.toThrow(/ajout seul : UPDATE interdit/);
    await expect(db.pool.query(`DELETE FROM audit_log`)).rejects.toThrow(/ajout seul : DELETE interdit/);
    await expect(db.pool.query(`TRUNCATE audit_log`)).rejects.toThrow(/ajout seul : TRUNCATE interdit/);
  });

  it("liste les plus récentes d'abord, au-delà de neuf entrées", async () => {
    // Régression : « ORDER BY id » visait l'identifiant converti en texte (« 9 » passait avant « 12 »).
    for (let i = 0; i < 12; i++) await audit(db.pool, { actor: "owner", action: "settings.module_toggled", target: `module-${i}` });
    const entries = await listAudit(db.pool, { limit: 3 });
    expect(entries.map((e) => e.target)).toEqual(["module-11", "module-10", "module-9"]);
    const ids = (await listAudit(db.pool, { limit: 50 })).map((e) => BigInt(e.id));
    expect(ids).toEqual([...ids].sort((a, b) => (a > b ? -1 : a < b ? 1 : 0)));
  });
});
