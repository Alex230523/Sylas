import { describe, expect, it } from "vitest";
import { attentionScore, STALE_DUE_DAYS } from "@/domains/mail/attention";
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
});
