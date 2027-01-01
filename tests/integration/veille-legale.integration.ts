import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { lastLegalReview, remindMissingLegalReview } from "@/domains/tasks/legal-review";
import { localDate } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Veille légale de janvier (ADR 0084), contre une vraie base : noter un passage, et le rappel quand il manque. */
let db: TestDatabase;
const today = localDate();
const thisYear = Number(today.slice(0, 4));
const notifications = async () =>
  (
    await db.pool.query<{ level: string; title: string; body: string; href: string; push: boolean; dedupe_key: string }>(
      `SELECT level, title, body, href, push, dedupe_key FROM notifications WHERE source = 'veille-legale' ORDER BY created_at`,
    )
  ).rows;

beforeAll(async () => {
  db = await createTestDatabase("veille_legale");
});
afterAll(() => db?.drop());

describe("rappel d'un contrôle manquant", () => {
  it("hors période : rien ; fin janvier sans passage : un rappel, une seule fois par étape", async () => {
    expect(await remindMissingLegalReview(db.pool, "2031-01-20")).toEqual({ notified: false, reason: "hors-periode" });
    // L'essai à blanc dit ce qu'il ferait, sans rien écrire.
    expect(await remindMissingLegalReview(db.pool, "2031-01-27", true)).toEqual({ notified: true, reason: "rappel" });
    expect(await notifications()).toEqual([]);
    expect(await remindMissingLegalReview(db.pool, "2031-01-27")).toEqual({ notified: true, reason: "rappel" });
    expect(await remindMissingLegalReview(db.pool, "2031-01-28")).toEqual({ notified: false, reason: "deja-rappele" });
    expect(await remindMissingLegalReview(db.pool, "2031-02-10")).toEqual({ notified: true, reason: "rappel" });
    expect(await remindMissingLegalReview(db.pool, "2031-03-01")).toEqual({ notified: false, reason: "deja-rappele" });
    expect(await remindMissingLegalReview(db.pool, "2031-04-01")).toEqual({ notified: false, reason: "hors-periode" });
    const sent = await notifications();
    expect(sent.map((n) => n.dedupe_key)).toEqual(["veille-legale-manquante-2031-janvier", "veille-legale-manquante-2031-fevrier"]);
    expect(sent[0]).toMatchObject({ level: "warning", title: "Veille légale 2031 : le contrôle de janvier n'a pas eu lieu" });
  });

  it("un passage noté pour l'année : plus de rappel ; celui d'une autre année ne compte pas", async () => {
    await db.pool.query(`INSERT INTO legal_reviews (year, reviewed_on) VALUES (2032, '2032-01-05'), (2033, '2033-01-05')`);
    expect(await remindMissingLegalReview(db.pool, "2032-01-27")).toEqual({ notified: false, reason: "fait" });
    expect(await remindMissingLegalReview(db.pool, "2034-01-27")).toEqual({ notified: true, reason: "rappel" });
  });
});

describe("noter un passage", () => {
  it("par l'action : une ligne, un événement sans montant, une notification même quand rien ne change", async () => {
    await runAction(db.pool, { kind: "owner" }, "tasks.legal_review.record", { year: thisYear });
    expect(await lastLegalReview(db.pool, thisYear)).toEqual({
      year: thisYear,
      reviewedOn: today,
      proposals: 0,
      pending: 0,
      unverified: 0,
    });
    const event = (
      await db.pool.query<{ payload: unknown }>(
        `SELECT payload FROM events WHERE type = 'task.legal_review_recorded' ORDER BY id DESC LIMIT 1`,
      )
    ).rows[0]!;
    expect(event.payload).toEqual({ year: thisYear, proposals: 0, pending: 0 });
    const sent = (await notifications()).at(-1)!;
    expect(sent).toMatchObject({ level: "info", title: `Veille légale ${thisYear} : rien ne change`, href: "/taches", push: true });
  });

  it("des modifications proposées : un avertissement qui mène à « À valider » ; le dernier passage l'emporte", async () => {
    await db.pool.query("UPDATE notifications SET read_at = now()");
    await db.pool.query("DELETE FROM notifications WHERE dedupe_key = $1", [`veille-legale-${thisYear}-${today}`]);
    await runAction(db.pool, { kind: "owner" }, "tasks.legal_review.record", { year: thisYear, proposals: 2, pending: 1, unverified: 3 });
    expect(await lastLegalReview(db.pool, thisYear)).toMatchObject({ proposals: 2, pending: 1, unverified: 3 });
    const sent = (await notifications()).at(-1)!;
    expect(sent).toMatchObject({
      level: "warning",
      title: `Veille légale ${thisYear} : 2 modifications proposées`,
      href: "/assistant#propositions",
    });
    expect(sent.body).toContain("3 repères n'ont pas pu être vérifiés");
  });

  it("noté à la main par Alex : la trace, sans notification ; le rappel ne part plus", async () => {
    const before = (await notifications()).length;
    await runAction(db.pool, { kind: "owner" }, "tasks.legal_review.record", { year: 2035, byHand: true });
    expect(await lastLegalReview(db.pool, 2035)).toMatchObject({ year: 2035, proposals: 0 });
    expect((await notifications()).length).toBe(before);
    expect(await remindMissingLegalReview(db.pool, "2035-01-27")).toEqual({ notified: false, reason: "fait" });
  });

  it("une entrée hors bornes est refusée, rien n'est écrit", async () => {
    const before = (await db.pool.query("SELECT count(*)::int AS n FROM legal_reviews")).rows[0].n;
    await expect(runAction(db.pool, { kind: "owner" }, "tasks.legal_review.record", { year: 1990 })).rejects.toThrow();
    expect((await db.pool.query("SELECT count(*)::int AS n FROM legal_reviews")).rows[0].n).toBe(before);
  });
});
