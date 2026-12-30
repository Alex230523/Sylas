import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { listMissed, requestFailedSyncs } from "@/connectors/missed";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** « Ce qui n'est pas passé » : la liste lue en base, et « Tout relancer ». Connecteurs FICTIFS. */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("pas_passe");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, status, last_error, consecutive_failures) VALUES
       ('banque', 'demo', 'Banque fictive', true, 'error', 'Le service n''a pas répondu.', 2),
       ('agenda', 'demo', 'Agenda fictif', true, 'ok', NULL, 0),
       ('mails', 'demo', 'Mails fictifs', true, 'needs_auth', NULL, 0),
       ('coupe', 'demo', 'Connecteur coupé', false, 'error', 'Ancienne erreur.', 9)`,
  );
});

afterAll(async () => {
  await db?.drop();
});

describe("ce qui n'est pas passé", () => {
  it("liste l'échec et l'accès à refaire ; ni ce qui va bien, ni ce qui est coupé", async () => {
    const items = await listMissed(db.pool);
    expect(items.map((i) => [i.connectorId, i.action])).toEqual([
      ["mails", "reauth"],
      ["banque", "sync"],
    ]);
  });

  it("« Tout relancer » ne demande que les connecteurs en échec et actifs, et le note à l'audit", async () => {
    expect(await requestFailedSyncs(db.pool, "owner")).toEqual(["banque"]);
    const asked = await db.pool.query<{ id: string }>(`SELECT id FROM connectors WHERE sync_requested_at IS NOT NULL ORDER BY id`);
    expect(asked.rows.map((r) => r.id)).toEqual(["banque"]);
    expect((await listMissed(db.pool)).find((i) => i.connectorId === "banque")?.pending).toBe(true);
    const audit = await listAudit(db.pool, { limit: 5 });
    expect(audit.some((a) => a.action === "connectors.sync_requested" && a.target === "banque")).toBe(true);
  });
});
