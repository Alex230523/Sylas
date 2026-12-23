import { describe, expect, it } from "vitest";
import { alertContent, decideAlert, quietPeriodAt, type AlertRule, type AlertSubject } from "@/domains/messages/alert-rules";
import { relayRow, slackRow } from "@/domains/messages/diagnostic";

/** Communication V7, étape 09E (MSG9) : la règle qui gagne, la tranquillité, le contenu et l'état des plateformes, sans base. */
const subject: AlertSubject = {
  threadId: "fil",
  personId: "lou",
  contextId: "club",
  platform: "WhatsApp",
  privateMode: false,
  excluded: false,
  direct: true,
};
const rule = (scope: AlertRule["scope"], target: string, mode: AlertRule["mode"], throughQuiet = false): AlertRule => ({
  id: `${scope}-${mode}`,
  scope,
  target,
  mode,
  throughQuiet,
});
const decide = (
  rules: AlertRule[],
  quiet: string | null = null,
  s: Partial<AlertSubject> = {},
  defaultMode: "notify" | "silent" = "notify",
) => decideAlert({ ...subject, ...s }, rules, { defaultMode, quiet });

describe("règle gagnante", () => {
  it("la plus précise l'emporte, une seule décision même si plusieurs correspondent", () => {
    const rules = [rule("plateforme", "WhatsApp", "silent"), rule("projet", "club", "notify"), rule("contact", "lou", "silent")];
    expect(decide(rules)).toMatchObject({ alert: false, rule: { scope: "contact" } });
    expect(decide([...rules, rule("conversation", "fil", "notify")])).toMatchObject({ alert: true, rule: { scope: "conversation" } });
    expect(decide([], null, {}, "silent").alert).toBe(false);
  });

  it("la règle d'un contact ne décide pas pour tout un groupe", () => {
    expect(decide([rule("contact", "lou", "silent")], null, { direct: false }).alert).toBe(true);
  });

  it("le mode privé passe avant tout, même une exception", () => {
    expect(decide([rule("conversation", "fil", "notify", true)], null, { privateMode: true })).toMatchObject({ alert: false, rule: null });
  });

  it("la tranquillité fait taire, sauf une exception qu'aucune règle plus précise ne contredit", () => {
    expect(decide([rule("conversation", "fil", "notify")], "de 22:00 à 07:00").alert).toBe(false);
    expect(decide([rule("contact", "lou", "notify", true)], "de 22:00 à 07:00").alert).toBe(true);
    expect(decide([rule("contact", "lou", "notify"), rule("projet", "club", "notify", true)], "nuit").alert).toBe(true);
    expect(decide([rule("conversation", "fil", "silent"), rule("contact", "lou", "notify", true)], "nuit").alert).toBe(false);
  });
});

describe("périodes de tranquillité", () => {
  const night = { id: "n", days: [5], startsAt: "22:00", endsAt: "07:30" };
  it("passe minuit : le jour est celui où elle commence", () => {
    expect(quietPeriodAt([night], 5, "21:59")).toBeNull();
    expect(quietPeriodAt([night], 5, "22:00")).toBe(night);
    expect(quietPeriodAt([night], 6, "07:29")).toBe(night);
    expect(quietPeriodAt([night], 6, "07:30")).toBeNull();
    expect(quietPeriodAt([night], 5, "06:00")).toBeNull();
    expect(quietPeriodAt([{ ...night, days: [7] }], 1, "06:00")).not.toBeNull();
  });
  it("deux périodes qui se chevauchent se cumulent", () => {
    const day = { id: "j", days: [5], startsAt: "20:00", endsAt: "23:00" };
    expect(quietPeriodAt([day, night], 5, "21:00")).toBe(day);
    expect(quietPeriodAt([day, night], 5, "23:30")).toBe(night);
  });
});

describe("contenu de l'alerte", () => {
  const facts = {
    name: "Lou Fictive",
    platform: "WhatsApp",
    project: "Club fictif",
    excerpt: "On se voit à 11 h ?",
    unread: 2,
    priority: true,
    due: "2026-12-24",
  };
  it("neutre par défaut, même avec des champs choisis", () => {
    expect(alertContent(false, ["nom", "debut"], facts)).toEqual({ title: "Messages", body: "De nouveaux messages sont arrivés." });
  });
  it("les champs choisis seulement, l'action et la priorité d'abord", () => {
    expect(alertContent(true, ["nom", "plateforme"], facts)).toEqual({ title: "Lou Fictive", body: "WhatsApp" });
    expect(alertContent(true, ["nom", "plateforme", "projet", "debut", "resume", "priorite", "action"], facts).body).toBe(
      "Prioritaire · Réponse attendue avant le 24/12/2026 · WhatsApp · Club fictif · 2 messages non lus · On se voit à 11 h ?",
    );
    expect(JSON.stringify(alertContent(true, ["plateforme"], facts))).not.toContain("Lou");
  });
  it("un long message est coupé, les champs choisis restent", () => {
    const { body } = alertContent(true, ["nom", "projet", "debut"], { ...facts, excerpt: "mot ".repeat(200) });
    expect(body.length).toBeLessThanOrEqual(140);
    expect(body.startsWith("Club fictif · mot")).toBe(true);
    expect(body.endsWith("…")).toBe(true);
  });
});

describe("état des plateformes", () => {
  const ok = { state: "ok" as const, checked: "2026-12-23T10:00:00Z" };
  it("un Mac arrêté l'emporte sur un vieux « à jour »", () => {
    expect(relayRow({ state: "stopped" }, ok)).toMatchObject({ status: "critical", action: { kind: "mac" } });
    expect(relayRow({ state: "late" }, ok).status).toBe("warning");
    expect(relayRow({ state: "fresh" }, ok)).toMatchObject({ status: "ok", action: null });
    expect(relayRow({ state: "fresh" }, { ...ok, state: "disconnected" }).action?.kind).toBe("beeper");
    expect(relayRow({ state: "fresh" }, null).status).toBe("unknown");
  });
  it("Slack : jeton refusé à remplacer, échec à réessayer", () => {
    const c = { enabled: true, status: "ok", last_success_at: null, sync_interval_minutes: 10, sync_requested_at: null };
    expect(slackRow({ ...c, status: "needs_auth" }).action?.kind).toBe("reauthorize");
    expect(slackRow({ ...c, status: "error" }).action?.kind).toBe("sync");
    expect(slackRow(c).status).toBe("ok");
    expect(slackRow(null).state).toBe("Pas branché");
  });
});
