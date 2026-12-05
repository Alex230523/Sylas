import { describe, expect, it } from "vitest";
import { EVENT_SCHEMAS } from "@/lib/events/catalog";
import { findModule } from "@/lib/modules/registry";
import { PURPOSES } from "@/ai/models";
import { BUILTIN_HANDLERS } from "@/automations/builtin";
import { BUILTIN_RULES } from "@/automations/catalog";
import { describeRule, renderTitle, ruleDefinitionSchema, ruleMatches, RULE_TRIGGERS } from "@/automations/rules";
import { describeSchedule, nextRun, scheduleSchema } from "@/automations/schedule";
import { freeSlots, mergeIntervals, placeTasks } from "@/domains/calendar/free-slots";

/** Centre d'automatisations : horaires, règles d'Alex, catalogue, créneaux libres (fonctions pures). */
const at = (iso: string) => new Date(iso);

describe("horaires (heure de Bruxelles)", () => {
  it("calcule le prochain passage quotidien, hebdomadaire et périodique", () => {
    // 1er décembre 2026, 05:00 UTC = 06:00 à Bruxelles (heure d'hiver).
    expect(nextRun({ kind: "daily", at: "06:30" }, at("2026-12-01T05:00:00Z"))).toEqual(at("2026-12-01T05:30:00Z"));
    expect(nextRun({ kind: "daily", at: "06:30" }, at("2026-12-01T05:30:00Z"))).toEqual(at("2026-12-02T05:30:00Z"));
    // Dimanche 18 h, vu un mardi.
    expect(nextRun({ kind: "weekly", weekday: 6, at: "18:00" }, at("2026-12-01T10:00:00Z"))).toEqual(at("2026-12-06T17:00:00Z"));
    // Le dimanche à 18 h pile : la semaine suivante.
    expect(nextRun({ kind: "weekly", weekday: 6, at: "18:00" }, at("2026-12-06T17:00:00Z"))).toEqual(at("2026-12-13T17:00:00Z"));
    expect(nextRun({ kind: "interval", minutes: 10 }, at("2026-12-01T10:00:00Z"))).toEqual(at("2026-12-01T10:10:00Z"));
  });

  it("suit les changements d'heure", () => {
    // Passage à l'heure d'été le 28 mars 2027 : 6 h 30 est à 04:30 UTC le lendemain.
    expect(nextRun({ kind: "daily", at: "06:30" }, at("2027-03-27T06:00:00Z"))).toEqual(at("2027-03-28T04:30:00Z"));
    // Retour à l'heure d'hiver le 31 octobre 2027.
    expect(nextRun({ kind: "daily", at: "06:30" }, at("2027-10-30T05:00:00Z"))).toEqual(at("2027-10-31T05:30:00Z"));
  });

  it("se décrit en français et refuse un horaire invalide", () => {
    expect(describeSchedule({ kind: "daily", at: "06:30" })).toBe("chaque jour à 06 h 30");
    expect(describeSchedule({ kind: "weekly", weekday: 4, at: "17:00" })).toBe("chaque vendredi à 17 h 00");
    expect(describeSchedule({ kind: "interval", minutes: 10 })).toBe("toutes les 10 minutes");
    expect(describeSchedule({ kind: "interval", minutes: 60 })).toBe("toutes les heures");
    expect(describeSchedule({ kind: "interval", minutes: 2880 })).toBe("tous les 2 jours");
    expect(scheduleSchema.safeParse({ kind: "daily", at: "24:00" }).success).toBe(false);
    expect(scheduleSchema.safeParse({ kind: "weekly", weekday: 7, at: "08:00" }).success).toBe(false);
  });
});

describe("règles d'Alex", () => {
  const invoiceRule = ruleDefinitionSchema.parse({
    trigger: { event: "mail.triaged" },
    conditions: { mailType: "facture", minUrgency: 3 },
    action: { type: "create_task", title: "Payer : {titre}", dueInDays: 3 },
  });

  it("ne réagit qu'aux événements et conditions choisis", () => {
    const event = (payload: Record<string, unknown>, contextId: string | null = null) => ({ type: "mail.triaged", payload, contextId });
    expect(ruleMatches(invoiceRule, event({ type: "facture", urgency: 3 }))).toBe(true);
    expect(ruleMatches(invoiceRule, event({ type: "facture", urgency: 2 }))).toBe(false);
    expect(ruleMatches(invoiceRule, event({ type: "info", urgency: 4 }))).toBe(false);
    expect(ruleMatches(invoiceRule, { type: "task.completed", payload: {}, contextId: null })).toBe(false);
    const club = ruleDefinitionSchema.parse({
      trigger: { event: "task.completed" },
      conditions: { contextId: "tigerstorm" },
      action: { type: "notify", title: "Bravo" },
    });
    expect(ruleMatches(club, { type: "task.completed", payload: {}, contextId: "tigerstorm" })).toBe(true);
    expect(ruleMatches(club, { type: "task.completed", payload: {}, contextId: "perso" })).toBe(false);
  });

  it("se lit comme une phrase", () => {
    expect(describeRule(invoiceRule)).toBe(
      "Quand un mail est trié (facture, urgence haute ou plus) → créer la tâche « Payer : {titre} » pour dans 3 jours",
    );
    expect(
      describeRule(
        ruleDefinitionSchema.parse({
          trigger: { event: "parcel.updated" },
          conditions: { parcelStatus: "delivered" },
          action: { type: "notify", title: "Colis livré", push: true },
        }),
      ),
    ).toBe("Quand un colis change d'état (livré) → me prévenir « Colis livré » sur l'iPhone");
    expect(renderTitle("Payer : {titre}", "Facture 114")).toBe("Payer : Facture 114");
    expect(renderTitle("Payer : {titre}", null)).toBe("Payer : élément");
  });

  it("n'accepte que des actions sûres et des déclencheurs connus", () => {
    expect(
      ruleDefinitionSchema.safeParse({ trigger: { event: "mail.triaged" }, action: { type: "send_mail", to: "x@example.test" } }).success,
    ).toBe(false);
    expect(ruleDefinitionSchema.safeParse({ trigger: { event: "item.archived" }, action: { type: "notify", title: "x" } }).success).toBe(
      false,
    );
    for (const event of Object.keys(RULE_TRIGGERS)) expect(EVENT_SCHEMAS, event).toHaveProperty([event]);
  });
});

describe("catalogue des automatisations", () => {
  it("décrit chaque règle avec son code, ses modules et ses déclencheurs", () => {
    const ids = BUILTIN_RULES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const rule of BUILTIN_RULES) {
      expect(rule.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      for (const m of rule.modules) expect(findModule(m), `${rule.id} → ${m}`).toBeDefined();
      for (const e of rule.events ?? []) expect(EVENT_SCHEMAS, `${rule.id} → ${e}`).toHaveProperty([e]);
      if (rule.ai) expect(PURPOSES).toHaveProperty([rule.ai]);
      const handler = BUILTIN_HANDLERS[rule.id];
      expect(handler, rule.id).toBeDefined();
      // Un horaire demande un passage programmé ; des événements demandent une réaction ou un réveil.
      if (rule.schedule) expect(handler!.onSchedule, rule.id).toBeDefined();
      if (rule.events?.length) expect(Boolean(handler!.onEvent || handler!.wakeOn), rule.id).toBe(true);
      expect(Boolean(rule.schedule || rule.events?.length), rule.id).toBe(true);
      // Ce qui agit hors de SYLAS est coupé par défaut ou validé par Alex : propositions (semaine, mode absence),
      // ou scène choisie par Alex lui-même dans Réglages › Maison (soirée Streameo : rien sans scène choisie),
      // ou geste écrit par Alex dans une condition d'entretien du plan 3D (rien sans condition posée),
      // ou lecture du lien qu'Alex vient lui-même de partager (aperçu accepté au cadrage du lot 11),
      // ou sujets d'Open Library demandés par l'ISBN seul (genre des livres, accepté au cadrage du lot 12).
      if (rule.outbound && rule.defaultEnabled)
        expect([
          "semaine-planifiee",
          "mode-absence",
          "soiree-streameo",
          "entretien-homestead",
          "trouvailles-homestead",
          "genres-livres",
        ]).toContain(rule.id);
    }
    expect(Object.keys(BUILTIN_HANDLERS).sort()).toEqual([...ids].sort());
  });
});

describe("créneaux libres", () => {
  // Lundi 7 décembre 2026, Bruxelles (UTC+1).
  const monday = "2026-12-07";
  const now = at("2026-12-06T20:00:00Z");

  it("trouve les trous des heures de travail, hors occupations", () => {
    const busy = [
      { start: at("2026-12-07T09:00:00Z"), end: at("2026-12-07T10:00:00Z") }, // 10 h – 11 h
      { start: at("2026-12-07T09:30:00Z"), end: at("2026-12-07T10:20:00Z") }, // chevauche : jusqu'à 11 h 20
    ];
    const slots = freeSlots({ busy, from: monday, days: 1, now, minMinutes: 30 });
    expect(slots.map((s) => [s.start.toISOString(), s.end.toISOString()])).toEqual([
      ["2026-12-07T08:00:00.000Z", "2026-12-07T09:00:00.000Z"], // 9 h – 10 h
      ["2026-12-07T10:30:00.000Z", "2026-12-07T11:00:00.000Z"], // 11 h 30 (quart d'heure rond après 11 h 20) – 12 h
      ["2026-12-07T12:30:00.000Z", "2026-12-07T17:00:00.000Z"], // 13 h 30 – 18 h
    ]);
    // Samedi et dimanche ne sont pas travaillés.
    expect(freeSlots({ busy: [], from: "2026-12-12", days: 2, now, minMinutes: 30 })).toEqual([]);
  });

  it("ne propose jamais le passé", () => {
    const slots = freeSlots({ busy: [], from: monday, days: 1, now: at("2026-12-07T14:05:00Z"), minMinutes: 30 });
    expect(slots[0]!.start.toISOString()).toBe("2026-12-07T14:15:00.000Z");
  });

  it("place les tâches dans l'ordre, avec une marge et un plafond par jour", () => {
    const slots = freeSlots({ busy: [], from: monday, days: 2, now, minMinutes: 30 });
    const placed = placeTasks(
      [
        { id: "a", minutes: 120 },
        { id: "b", minutes: 60 },
        { id: "c", minutes: 300 },
        { id: "d", minutes: 30 },
      ],
      slots,
      { maxPerDay: 2, dayOf: (d) => d.toISOString().slice(0, 10) },
    );
    expect(placed.map((p) => [p.taskId, p.start.toISOString()])).toEqual([
      ["a", "2026-12-07T08:00:00.000Z"],
      ["b", "2026-12-07T12:30:00.000Z"],
      ["d", "2026-12-08T08:00:00.000Z"],
    ]);
    expect(mergeIntervals([])).toEqual([]);
  });
});
