import { describe, expect, it } from "vitest";
import { authorize, type Principal } from "@/actions/action";
import { AGENT_READS, catalogFor, resultId } from "@/actions/gateway";
import { getAction, listActions } from "@/actions/registry";
import { agentInputSchema, agentPatchSchema, OPENABLE_MODULES } from "@/domains/agents/agents";
import { describeParams } from "@/domains/assistant/proposals";
import { effectivePolicy, type AgentGrant } from "@/lib/agents";

/** Agents (lot 17, ADR 0047 et 0050) : règles pures. */
const grant = (g: Partial<AgentGrant> = {}): AgentGrant => ({ active: true, modules: ["taches"], overrides: {}, ...g });
const agent = (g?: Partial<AgentGrant>, approved?: boolean): Principal => ({ kind: "agent", agentId: "a", grant: grant(g), approved });

describe("politique effective", () => {
  it("un écart d'Alex vaut, sauf pour ce qui est interdit aux agents", () => {
    expect(effectivePolicy("validation", "autonomous")).toBe("autonomous");
    expect(effectivePolicy("autonomous", "forbidden")).toBe("forbidden");
    expect(effectivePolicy("autonomous", undefined)).toBe("autonomous");
    expect(effectivePolicy("forbidden", "autonomous")).toBe("forbidden");
  });
});

describe("autorisation d'un agent", () => {
  it("refuse un agent sans accord relu en base, inactif, ou hors de ses modules", () => {
    const create = getAction("tasks.create");
    expect(authorize({ kind: "agent", agentId: "a" }, create).allowed).toBe(false);
    expect(authorize(agent({ active: false }), create).allowed).toBe(false);
    expect(authorize(agent({ modules: ["notes"] }), create)).toEqual({
      allowed: false,
      reason: "le module « taches » n'est pas ouvert à cet agent",
    });
    expect(authorize(agent(), create).allowed).toBe(true);
  });

  it("santé, journal et finances restent fermés même listés, et une validation n'ouvre que l'action validée", () => {
    expect(authorize(agent({ modules: ["finances"] }), getAction("finances.transaction.categorize")).allowed).toBe(false);
    expect(authorize(agent(), getAction("tasks.plan")).allowed).toBe(false);
    expect(authorize(agent({}, true), getAction("tasks.plan")).allowed).toBe(true);
    expect(authorize(agent({ overrides: { "tasks.create": "forbidden" } }, true), getAction("tasks.create")).allowed).toBe(false);
  });

  it("les actions sur les agents sont interdites à toute IA et demandent une connexion récente", () => {
    const names = listActions().filter((a) => a.name.startsWith("agents."));
    expect(names.length).toBe(5);
    for (const action of names) expect([action.agents, action.recentAuth]).toEqual(["forbidden", true]);
  });
});

describe("catalogue d'un agent", () => {
  it("ne contient que ses modules, sans action interdite, avec un schéma JSON pour chacune", () => {
    const catalog = catalogFor(
      { name: "Essai", modules: ["taches"], expiresAt: new Date("2027-01-01") },
      grant({ overrides: { "tasks.archive": "forbidden" } }),
    );
    expect(catalog.actions.every((a) => a.module === "taches" && a.name !== "tasks.archive")).toBe(true);
    expect(catalog.actions.every((a) => (a.inputSchema as { type?: string }).type === "object")).toBe(true);
    expect(catalog.tools.every((t) => t.name in AGENT_READS)).toBe(true);
  });

  it("santé, journal et finances ne peuvent pas être ouverts", () => {
    expect(OPENABLE_MODULES).not.toContain("sante");
    expect(OPENABLE_MODULES).not.toContain("finances");
    expect(agentInputSchema.safeParse({ name: "x", modules: ["journal"] }).success).toBe(false);
    // Un PATCH ne remet pas les modules à vide quand il ne les nomme pas.
    expect(agentPatchSchema.parse({ perMinute: 5 })).toEqual({ perMinute: 5 });
  });
});

describe("ce qu'Alex lit et ce que l'agent reçoit", () => {
  it("cite les paramètres entre guillemets, coupés, six au plus", () => {
    expect(describeParams({ title: "Appeler\nle garage", empty: "", n: 3 })).toBe("title : « Appeler le garage », n : « 3 »");
    expect(describeParams({ long: "x".repeat(100) })).toBe(`long : « ${"x".repeat(80)}… »`);
    expect(describeParams(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`k${i}`, i]))).split(", ")).toHaveLength(6);
  });

  it("l'agent ne reçoit que l'identifiant de ce qui a été créé", () => {
    expect(resultId({ id: "0f8e6a5c-1b2d-4e3f-8a9b-0c1d2e3f4a5b", title: "secret" })).toBe("0f8e6a5c-1b2d-4e3f-8a9b-0c1d2e3f4a5b");
    expect(resultId(undefined)).toBeNull();
    expect(resultId("pas un identifiant")).toBeNull();
  });
});
