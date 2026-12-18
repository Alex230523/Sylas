import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { dismissedRemarks } from "@/domains/assistant/remarks";
import { localDate } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * « SYLAS a remarqué » (plan unique 11) : une remarque écartée disparaît pour
 * la journée, et elle seule ; personne d'autre qu'Alex ne l'écarte.
 */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("remarques");
});

afterAll(async () => {
  await db?.drop();
});

describe("remarques écartées", () => {
  it("écarte la bonne remarque, pour aujourd'hui seulement, une seule fois", async () => {
    const today = localDate();
    expect(await dismissedRemarks(db.pool, today)).toEqual(new Set());
    await runAction(db.pool, { kind: "owner" }, "cockpit.remark.dismiss", { remark: "a-classer" });
    await runAction(db.pool, { kind: "owner" }, "cockpit.remark.dismiss", { remark: "a-classer" });
    // La bonne remarque, et elle seule.
    expect(await dismissedRemarks(db.pool, today)).toEqual(new Set(["a-classer"]));
    // Demain, elle peut revenir.
    expect(await dismissedRemarks(db.pool, "2099-01-01")).toEqual(new Set());
    // Un seul événement, qui dit quelle remarque sans rien en recopier.
    const events = await db.pool.query<{ payload: unknown; actor: string }>(
      `SELECT payload, actor FROM events WHERE type = 'assistant.remark_dismissed'`,
    );
    expect(events.rows).toEqual([{ payload: { remark: "a-classer" }, actor: "owner" }]);
  });

  it("refuse une remarque inconnue, un proche et une IA", async () => {
    await expect(runAction(db.pool, { kind: "owner" }, "cockpit.remark.dismiss", { remark: "autre-chose" })).rejects.toMatchObject({
      name: "ZodError",
    });
    await expect(
      runAction(db.pool, { kind: "member", userId: "proche", spaces: [] }, "cockpit.remark.dismiss", { remark: "seance-allegee" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "cockpit.remark.dismiss", { remark: "seance-allegee" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await dismissedRemarks(db.pool, localDate())).has("seance-allegee")).toBe(false);
  });
});
