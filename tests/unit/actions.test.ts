import { describe, expect, it } from "vitest";
import { z } from "zod";
import { actorOf, authorize, type Principal } from "@/actions/action";
import { getAction, isActionName, listActions } from "@/actions/registry";
import { MODULES } from "@/lib/modules/registry";

const owner: Principal = { kind: "owner" };
const capture: Principal = { kind: "token", scope: "capture", tokenId: "00000000-0000-4000-8000-000000000000" };
const member: Principal = { kind: "member", userId: "proche" };
const agent: Principal = { kind: "agent", agentId: "assistant" };
const worker: Principal = { kind: "system", actor: "worker" };

describe("règle commune d'autorisation (ADR 0045)", () => {
  it("Alex et le code de SYLAS peuvent tout ; un proche, encore rien (lot 16)", () => {
    for (const action of listActions()) {
      expect(authorize(owner, action).allowed).toBe(true);
      expect(authorize(worker, action).allowed).toBe(true);
      expect(authorize(member, action).allowed).toBe(false);
    }
  });

  it("un jeton de capture n'ouvre que la capture d'une tâche", () => {
    const allowed = listActions()
      .filter((a) => authorize(capture, a).allowed)
      .map((a) => a.name);
    expect(allowed).toEqual(["tasks.capture"]);
  });

  it("un agent suit la matrice d'autonomie : tâches seul, agenda et argent sur validation (ADR 0050)", () => {
    expect(authorize(agent, getAction("tasks.create")).allowed).toBe(true);
    expect(authorize(agent, getAction("tasks.update")).allowed).toBe(true);
    const plan = authorize(agent, getAction("tasks.plan"));
    expect(plan).toEqual({ allowed: false, reason: "tasks.plan demande la validation d'Alex" });
    for (const action of listActions().filter((a) => a.module === "cockpit")) expect(authorize(agent, action).allowed).toBe(false);
  });

  it("l'acteur du journal suit qui agit", () => {
    expect(actorOf(owner)).toBe("owner");
    expect(actorOf(capture)).toBe("owner");
    expect(actorOf(agent)).toBe("ai");
    expect(actorOf(worker)).toBe("worker");
    expect(() => actorOf(member)).toThrow();
  });
});

describe("catalogue des actions", () => {
  it("chaque clé répète le nom de l'action, chaque action a un module connu et une phrase en français", () => {
    const moduleIds = new Set(MODULES.map((m) => m.id));
    for (const action of listActions()) {
      expect(isActionName(action.name)).toBe(true);
      expect(getAction(action.name as never)).toBe(action);
      expect(action.name).toMatch(/^[a-z]+(\.[a-z_]+)+$/);
      expect(moduleIds.has(action.module)).toBe(true);
      expect(action.summary).toMatch(/^[A-ZÉ]/);
      expect(action.input).toBeInstanceOf(z.ZodType);
    }
    expect(new Set(listActions().map((a) => a.name)).size).toBe(listActions().length);
  });

  it("refuse une entrée invalide avant toute autorisation", () => {
    expect(() => getAction("tasks.update").input.parse({ id: "pas-un-uuid", patch: {} })).toThrow();
    expect(getAction("tasks.capture").input.parse({ text: "Appeler le garage", via: "shortcut" })).toMatchObject({ status: "inbox" });
  });
});
