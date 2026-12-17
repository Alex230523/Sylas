import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyOfflineOperations, type OfflineOperation } from "@/actions/offline";
import { runAction } from "@/actions/run";
import { offlineSnapshot } from "@/domains/offline/snapshot";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Le hors-ligne (lot 19, ADR 0049) contre une vraie base : la copie envoyée
 * au navigateur, puis le retour du réseau — rejouer ne double rien, un
 * élément changé entre-temps donne un conflit (jamais un écrasement), un
 * refus est noté et rendu à l'identique.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const now = () => new Date().toISOString();

beforeAll(async () => {
  db = await createTestDatabase("offline");
  // Un événement se crée dans un calendrier modifiable (poussé ensuite vers Apple Calendar par le travailleur).
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('icloud', 'icloud-caldav', 'iCloud', true, '{}')`);
  await db.pool.query(
    `INSERT INTO calendars (connector_id, remote_url, display_name, writable, is_default)
     VALUES ('icloud', 'https://caldav.example.test/alex/perso/', 'Perso', true, true)`,
  );
});
afterAll(async () => {
  await db?.drop();
});

async function newTask(title: string): Promise<string> {
  const task = await runAction(db.pool, owner, "tasks.create", { title });
  return (task as { id: string }).id;
}

async function versionOf(id: string): Promise<string> {
  const snapshot = await offlineSnapshot(db.pool);
  return snapshot.tasks.find((t) => t.id === id)!.version;
}

describe("la copie hors ligne", () => {
  it("garde les tâches actives, les notes (pas les modèles) et l'agenda à venir", async () => {
    const open = await newTask("Rappeler le plombier (essai)");
    const done = await newTask("Tâche finie (essai)");
    await runAction(db.pool, owner, "tasks.update", { id: done, patch: { status: "done" } });
    await runAction(db.pool, owner, "notes.note.create", { title: "Idées (essai)" });
    await runAction(db.pool, owner, "notes.note.create", { title: "Modèle (essai)", isTemplate: true });
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    await runAction(db.pool, owner, "calendar.event.create", { title: "Dentiste (essai)", startDate: tomorrow, startTime: "10:00" });

    const snapshot = await offlineSnapshot(db.pool);
    expect(snapshot.tasks.map((t) => t.id)).toContain(open);
    expect(snapshot.tasks.map((t) => t.id)).not.toContain(done);
    expect(snapshot.tasks.find((t) => t.id === open)!.version).toMatch(/^\d+$/);
    expect(snapshot.notes.map((n) => n.title)).toEqual(["Idées (essai)"]);
    expect(snapshot.events.map((e) => e.title)).toContain("Dentiste (essai)");
  });
});

describe("le retour du réseau", () => {
  it("applique dans l'ordre et ne refait rien quand on renvoie", async () => {
    const operations: OfflineOperation[] = [
      { id: randomUUID(), createdAt: now(), action: "tasks.create", input: { title: "Acheter du pain (hors ligne)" } },
      {
        id: randomUUID(),
        createdAt: now(),
        action: "notes.note.create",
        input: { title: "Note du train", text: "Première ligne\nDeuxième" },
      },
      {
        id: randomUUID(),
        createdAt: now(),
        action: "calendar.event.create",
        input: { title: "Café (hors ligne)", startDate: "2027-01-05", startTime: "09:30", durationMinutes: 30 },
      },
    ];
    const first = await applyOfflineOperations(db.pool, operations);
    expect(first.map((r) => r.outcome)).toEqual(["applied", "applied", "applied"]);
    expect(first.every((r) => r.itemId)).toBe(true);

    const again = await applyOfflineOperations(db.pool, operations);
    expect(again).toEqual(first);
    const count = await db.pool.query(`SELECT count(*)::int AS n FROM items WHERE title = 'Acheter du pain (hors ligne)'`);
    expect(count.rows[0].n).toBe(1);

    const note = await db.pool.query<{ body_text: string }>(`SELECT body_text FROM notes WHERE item_id = $1`, [first[1]!.itemId]);
    expect(note.rows[0]!.body_text).toContain("Deuxième");
    // Ce qui est fait hors ligne laisse les mêmes traces qu'en ligne : un événement par création.
    const events = await db.pool.query(`SELECT count(*)::int AS n FROM events WHERE item_id = ANY($1::uuid[])`, [
      first.map((r) => r.itemId),
    ]);
    expect(events.rows[0].n).toBeGreaterThanOrEqual(3);
  });

  it("modifie une tâche restée telle qu'Alex l'a vue", async () => {
    const id = await newTask("Écrire au notaire (essai)");
    const [result] = await applyOfflineOperations(db.pool, [
      {
        id: randomUUID(),
        createdAt: now(),
        action: "tasks.update",
        itemId: id,
        baseVersion: await versionOf(id),
        input: { status: "done" },
      },
    ]);
    expect(result!.outcome).toBe("applied");
    const row = await db.pool.query<{ status: string }>(`SELECT status FROM tasks WHERE item_id = $1`, [id]);
    expect(row.rows[0]!.status).toBe("done");
  });

  it("refuse d'écraser une tâche changée ailleurs, puis applique sur la nouvelle version", async () => {
    const id = await newTask("Réserver le train (essai)");
    const seen = await versionOf(id);
    await runAction(db.pool, owner, "tasks.update", { id, patch: { title: "Réserver le train de 8 h (essai)" } });

    const op = {
      id: randomUUID(),
      createdAt: now(),
      action: "tasks.update" as const,
      itemId: id,
      baseVersion: seen,
      input: { title: "Train" },
    };
    const [conflict] = await applyOfflineOperations(db.pool, [op]);
    expect(conflict!.outcome).toBe("conflict");
    expect(conflict!.serverVersion).not.toBe(seen);
    const title = await db.pool.query<{ title: string }>(`SELECT title FROM items WHERE id = $1`, [id]);
    expect(title.rows[0]!.title).toBe("Réserver le train de 8 h (essai)");
    // Renvoyée telle quelle, la même opération rend le même conflit.
    expect((await applyOfflineOperations(db.pool, [op]))[0]).toEqual(conflict);

    // « Réappliquer ma modification » : une nouvelle opération, sur la version du serveur.
    const [applied] = await applyOfflineOperations(db.pool, [{ ...op, id: randomUUID(), baseVersion: conflict!.serverVersion! }]);
    expect(applied!.outcome).toBe("applied");
    const after = await db.pool.query<{ title: string }>(`SELECT title FROM items WHERE id = $1`, [id]);
    expect(after.rows[0]!.title).toBe("Train");
  });

  it("note un refus sans arrêter la suite, et le rend à l'identique", async () => {
    const missing = randomUUID();
    const refused = {
      id: randomUUID(),
      createdAt: now(),
      action: "tasks.update" as const,
      itemId: missing,
      baseVersion: "1",
      input: { status: "done" as const },
    };
    const after = { id: randomUUID(), createdAt: now(), action: "tasks.create" as const, input: { title: "Après un refus (essai)" } };
    const results = await applyOfflineOperations(db.pool, [refused, after]);
    expect(results.map((r) => r.outcome)).toEqual(["rejected", "applied"]);
    expect((await applyOfflineOperations(db.pool, [refused]))[0]).toEqual(results[0]);
  });

  it("garde le journal 90 jours", async () => {
    await db.pool.query(
      `INSERT INTO offline_operations (id, action, outcome, received_at) VALUES ($1, 'tasks.create', 'applied', now() - interval '91 days')`,
      [randomUUID()],
    );
    await applyOfflineOperations(db.pool, []);
    const old = await db.pool.query(`SELECT count(*)::int AS n FROM offline_operations WHERE received_at < now() - interval '90 days'`);
    expect(old.rows[0].n).toBe(0);
  });
});
