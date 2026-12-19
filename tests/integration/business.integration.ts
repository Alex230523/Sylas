import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { listNotifications } from "@/lib/notifications/notifications";
import {
  archiveFunding,
  createAllowance,
  createFunding,
  createPayout,
  deleteAllowance,
  deletePayout,
  listAllowanceCaps,
  listAllowances,
  listFunding,
  listPayouts,
  saveAllowanceCap,
  updateFunding,
} from "@/domains/business/business";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Fenêtres des projets (lot 14B) contre une vraie base : plafonds 2026 posés
 * par la migration, journées défrayées et leurs alertes (une seule fois par
 * seuil), sponsors et subsides, versements. Les événements et l'audit ne
 * portent ni montant ni nom.
 */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("business");
});

afterAll(async () => {
  await db?.drop();
});

describe("défraiements", () => {
  it("la migration pose les plafonds 2026", async () => {
    const caps = await listAllowanceCaps(db.pool);
    expect(caps.find((c) => c.year === 2026 && c.kind === "volunteer_coach")).toMatchObject({ yearlyCapEur: 3233.91, dailyCapEur: 44.02 });
    expect(caps.find((c) => c.year === 2026 && c.kind === "social_worker")).toMatchObject({ yearlyCapEur: 7000, dailyCapEur: null });
  });

  it("une journée par régime et par jour ; alerte au passage de 80 % puis de 95 %, une seule fois", async () => {
    await saveAllowanceCap(
      db.pool,
      { year: 2026, kind: "volunteer", yearlyCapEur: 100, dailyCapEur: 40, source: "Plafond d'essai" },
      "owner",
    );
    await createAllowance(db.pool, { kind: "volunteer", day: "2026-03-01", amountEur: 40, contextId: "tigerstorm" }, "owner");
    await createAllowance(db.pool, { kind: "volunteer", day: "2026-03-02", amountEur: 40 }, "owner");
    await expect(createAllowance(db.pool, { kind: "volunteer", day: "2026-03-02", amountEur: 10 }, "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    let alerts = (await listNotifications(db.pool)).filter((n) => n.source === "business");
    expect(alerts.map((n) => n.title)).toEqual(["Défraiement de volontaire : 80 % du plafond 2026"]);
    expect(alerts[0]!.body).not.toMatch(/€|\d{2,}/);

    const third = await createAllowance(db.pool, { kind: "volunteer", day: "2026-03-03", amountEur: 16 }, "owner");
    alerts = (await listNotifications(db.pool)).filter((n) => n.source === "business");
    expect(alerts.map((n) => n.level).sort()).toEqual(["critical", "warning"]);

    // Retirer puis remettre une journée ne refait pas sonner l'alerte déjà envoyée.
    await deleteAllowance(db.pool, third, "owner");
    await createAllowance(db.pool, { kind: "volunteer", day: "2026-03-03", amountEur: 16 }, "owner");
    expect((await listNotifications(db.pool)).filter((n) => n.source === "business")).toHaveLength(2);
    expect(await listAllowances(db.pool, { from: "2026-01-01" })).toHaveLength(3);

    const events = (await db.pool.query(`SELECT payload FROM events WHERE type = 'business.allowance_changed' ORDER BY id`)).rows;
    expect(events.map((e) => e.payload.action)).toEqual(["created", "created", "created", "deleted", "created"]);
    expect(JSON.stringify(events)).not.toMatch(/40|16|tigerstorm/);
    const audit = (await listAudit(db.pool, { limit: 50 })).filter((a) => a.action === "business.allowance_changed");
    expect(audit).toHaveLength(5);
  });

  it("plan 31 : seuils réglables par plafond, gardés quand on corrige le montant, alerte au seuil choisi", async () => {
    // Travailleur social 2025 : un régime et une année à part, pour ne pas croiser le test précédent.
    await saveAllowanceCap(
      db.pool,
      { year: 2025, kind: "social_worker", yearlyCapEur: 1000, source: "Plafond d'essai", warnRatio: 0.5, criticalRatio: 0.7 },
      "owner",
    );
    // Corriger le montant sans dire les seuils les garde.
    await saveAllowanceCap(db.pool, { year: 2025, kind: "social_worker", yearlyCapEur: 1000, source: "Plafond corrigé" }, "owner");
    expect((await listAllowanceCaps(db.pool)).find((c) => c.year === 2025 && c.kind === "social_worker")).toMatchObject({
      warnRatio: 0.5,
      criticalRatio: 0.7,
      source: "Plafond corrigé",
    });
    // Un seul seuil qui passerait au-dessus de l'autre : refusé proprement.
    await expect(
      saveAllowanceCap(db.pool, { year: 2025, kind: "social_worker", yearlyCapEur: 1000, source: "x", warnRatio: 0.8 }, "owner"),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    // Un plafond neuf sans seuils prend 80 % et 95 %.
    await saveAllowanceCap(db.pool, { year: 2027, kind: "social_worker", yearlyCapEur: 1000, source: "Plafond d'essai" }, "owner");
    expect((await listAllowanceCaps(db.pool)).find((c) => c.year === 2027 && c.kind === "social_worker")).toMatchObject({
      warnRatio: 0.8,
      criticalRatio: 0.95,
    });

    const before = (await listNotifications(db.pool)).filter((n) => n.source === "business").length;
    await createAllowance(db.pool, { kind: "social_worker", day: "2025-05-01", amountEur: 550 }, "owner");
    let alerts = (await listNotifications(db.pool)).filter((n) => n.source === "business");
    expect(alerts).toHaveLength(before + 1);
    expect(alerts.find((n) => n.title.includes("2025"))).toMatchObject({
      title: "Travailleur social : 50 % du plafond 2025",
      level: "warning",
    });
    await createAllowance(db.pool, { kind: "social_worker", day: "2025-05-02", amountEur: 200 }, "owner");
    alerts = (await listNotifications(db.pool)).filter((n) => n.source === "business" && n.title.includes("2025"));
    expect(alerts.map((n) => n.level).sort()).toEqual(["critical", "warning"]);
  });
});

describe("sponsors et subsides", () => {
  it("s'ajoutent, se modifient, sortent de la liste", async () => {
    const id = await createFunding(
      db.pool,
      {
        contextId: "tigerstorm",
        kind: "sponsor",
        name: "Sponsor Exemple",
        amountEur: 6000,
        perYear: true,
        payment: "mars et septembre",
        conditions: "Logo sur les maillots",
      },
      "owner",
    );
    await createFunding(
      db.pool,
      { contextId: "tigerstorm", kind: "subsidy", name: "Subside Exemple", amountEur: 4000, nextStep: "Rapport", nextOn: "2027-01-15" },
      "owner",
    );
    await updateFunding(db.pool, id, { amountEur: 6500, notes: "Renouvellement à discuter" }, "owner");
    let list = await listFunding(db.pool, "tigerstorm");
    expect(list.map((f) => [f.kind, f.name, f.amountEur])).toEqual([
      ["sponsor", "Sponsor Exemple", 6500],
      ["subsidy", "Subside Exemple", 4000],
    ]);
    expect(list[0]).toMatchObject({ perYear: true, payment: "mars et septembre", notes: "Renouvellement à discuter" });
    await archiveFunding(db.pool, id, "owner");
    list = await listFunding(db.pool, "tigerstorm");
    expect(list.map((f) => f.name)).toEqual(["Subside Exemple"]);
    await expect(archiveFunding(db.pool, id, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    const payloads = (await db.pool.query(`SELECT payload FROM events WHERE type = 'business.funding_changed' ORDER BY id`)).rows;
    expect(JSON.stringify(payloads)).not.toMatch(/Exemple|6500|4000/);
  });
});

describe("versements", () => {
  it("se notent et se retirent", async () => {
    const id = await createPayout(
      db.pool,
      { contextId: "pret", kind: "royalties", paidOn: "2026-03-12", grossEur: 3000, withholdingRate: 0.15 },
      "owner",
    );
    expect(await listPayouts(db.pool, "pret")).toEqual([
      expect.objectContaining({ kind: "royalties", paidOn: "2026-03-12", grossEur: 3000, withholdingRate: 0.15 }),
    ]);
    await deletePayout(db.pool, id, "owner");
    expect(await listPayouts(db.pool, "pret")).toEqual([]);
  });
});
