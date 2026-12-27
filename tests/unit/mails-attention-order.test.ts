import { describe, expect, it } from "vitest";
import { agePenalty, AGE_MAX_POINTS, attentionScore, STALE_DUE_DAYS } from "@/domains/mail/attention";
import { addDays } from "@/lib/time";

/** L'ordre de « À traiter » : une échéance compte tant qu'elle n'est pas trop ancienne. Dates fictives. */
describe("ordre des mails à traiter", () => {
  const today = "2026-12-27";
  const base = { reasons: ["reply" as const], urgency: 2, relation: null };
  const score = (dueOn: string | null) => attentionScore({ ...base, dueOn }, today);

  it("une échéance d'aujourd'hui ou dépassée depuis peu fait passer devant", () => {
    expect(score(today)).toBe(score(null) + 100);
    expect(score(addDays(today, -1))).toBe(score(null) + 100);
    expect(score(addDays(today, -STALE_DUE_DAYS))).toBe(score(null) + 100);
  });

  it("une échéance dépassée depuis plus de trente jours ne pèse plus ; une échéance à venir non plus", () => {
    expect(score(addDays(today, -STALE_DUE_DAYS - 1))).toBe(score(null));
    expect(score("2025-03-17")).toBe(score(null));
    expect(score(addDays(today, 3))).toBe(score(null));
  });

  it("un mail qui traîne perd des points : rien pendant deux semaines, puis deux par semaine entamée, vingt au plus", () => {
    expect([0, 7, 14].map(agePenalty)).toEqual([0, 0, 0]);
    expect([15, 21, 22, 28, 35].map(agePenalty)).toEqual([2, 2, 4, 4, 6]);
    expect([70, 84, 119].map(agePenalty)).toEqual([16, 20, 20]);
    expect(agePenalty(249)).toBe(AGE_MAX_POINTS);
    expect(agePenalty(5000)).toBe(AGE_MAX_POINTS);
  });

  it("l'âge compte dans l'ordre, sans jamais passer devant une échéance du jour", () => {
    const at = (days: number) => new Date(Date.parse(`${today}T10:00:00Z`) - days * 86_400_000);
    const fresh = attentionScore({ ...base, dueOn: null, receivedAt: at(1) }, today);
    const old = attentionScore({ ...base, dueOn: null, receivedAt: at(200) }, today);
    expect(fresh - old).toBe(20);
    // Sans date de réception, l'âge ne compte pas.
    expect(attentionScore({ ...base, dueOn: null }, today)).toBe(fresh);
    // Un vieux mail dont l'échéance tombe aujourd'hui reste devant un mail d'hier sans échéance.
    expect(attentionScore({ ...base, dueOn: today, receivedAt: at(200) }, today)).toBeGreaterThan(fresh);
    // Une réponse attendue vieille de plus de six mois reste devant un simple document d'hier.
    expect(old).toBeGreaterThan(
      attentionScore({ reasons: ["document"], urgency: 2, relation: null, dueOn: null, receivedAt: at(1) }, today),
    );
  });
});
