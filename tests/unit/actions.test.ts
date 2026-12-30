import { describe, expect, it } from "vitest";
import { z } from "zod";
import { actorOf, authorize, type Principal } from "@/actions/action";
import { getAction, isActionName, listActions } from "@/actions/registry";
import { MODULES } from "@/lib/modules/registry";

const owner: Principal = { kind: "owner" };
const capture: Principal = { kind: "token", scope: "capture", tokenId: "00000000-0000-4000-8000-000000000000" };
const member: Principal = { kind: "member", userId: "proche", spaces: [] };
// L'assistant de SYLAS : tous les modules, la politique de chaque action telle quelle.
const agent: Principal = { kind: "agent", agentId: "assistant", grant: { active: true, modules: null, overrides: {} } };
const worker: Principal = { kind: "system", actor: "worker" };

describe("règle commune d'autorisation (ADR 0045)", () => {
  it("Alex et le code de SYLAS peuvent tout ; un proche sans espace, rien", () => {
    for (const action of listActions()) {
      expect(authorize(owner, action).allowed).toBe(true);
      expect(authorize(worker, action).allowed).toBe(true);
      expect(authorize(member, action).allowed).toBe(false);
    }
  });

  it("un proche n'agit que dans un espace ouvert, au niveau ouvert (lot 16)", () => {
    const all: Principal = {
      kind: "member",
      userId: "proche",
      spaces: (["maison", "streameo", "vacances", "livres", "wishlist"] as const).map((space) => ({ space, level: "write" as const })),
    };
    // Même avec tous les espaces en écriture, seules les actions déclarées partagées lui sont ouvertes.
    expect(
      listActions()
        .filter((a) => authorize(all, a).allowed)
        .map((a) => a.name)
        .sort(),
    ).toEqual([
      "library.borrow.cancel",
      "library.borrow.request",
      "streameo.watch.forget_mine",
      "travel.shared_checklist.add",
      "travel.shared_checklist.toggle",
      "wishlist.release",
      "wishlist.reserve",
    ]);
    const reader: Principal = { kind: "member", userId: "proche", spaces: [{ space: "livres", level: "read" }] };
    expect(authorize(reader, getAction("library.borrow.request"))).toEqual({
      allowed: false,
      reason: "l'espace « livres » n'est pas ouvert en écriture",
    });
    // Ce que voient les proches se décide par Alex seul, Face ID juste avant.
    for (const name of ["calendar.calendar.share", "streameo.profile.assign", "travel.trip.share"] as const) {
      expect([getAction(name).agents, getAction(name).recentAuth]).toEqual(["forbidden", true]);
    }
    for (const name of ["library.borrow.request", "library.borrow.cancel", "wishlist.reserve", "wishlist.release"] as const) {
      expect(getAction(name).agents).toBe("forbidden");
      expect(authorize(agent, getAction(name)).allowed).toBe(false);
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

  it("agenda : un événement se propose à la validation ; relancer un envoi en échec, l'IA le fait seule", () => {
    for (const name of ["calendar.event.create", "calendar.event.update", "calendar.event.delete", "calendar.calendar.update"] as const) {
      expect(authorize(agent, getAction(name))).toEqual({ allowed: false, reason: `${name} demande la validation d'Alex` });
    }
    expect(authorize(agent, getAction("calendar.outbox.retry")).allowed).toBe(true);
    expect(authorize(agent, getAction("tasks.deadline.create")).allowed).toBe(true);
    expect(authorize(agent, getAction("tasks.deadline.delete")).allowed).toBe(false);
  });

  it("finances : l'IA classe seule, mais ne tranche pas ses propositions ni ne touche à ses limites", () => {
    expect(authorize(agent, getAction("finances.transaction.categorize")).allowed).toBe(true);
    for (const name of [
      "finances.suggestion.decide",
      "finances.auto_category.undo",
      "finances.settings.update",
      "budget.settings.update",
    ] as const) {
      expect(authorize(agent, getAction(name))).toEqual({ allowed: false, reason: `${name} est interdit aux agents` });
    }
    expect(authorize(agent, getAction("finances.advance.mark")).allowed).toBe(false);
  });

  it("santé : interdit à toute IA, connexion récente exigée sauf pour noter une prise", () => {
    const health = listActions().filter((a) => a.module === "sante");
    expect(health.length).toBeGreaterThan(20);
    for (const action of health) {
      expect(action.name).toMatch(/^health\./);
      expect(action.agents).toBe("forbidden");
      expect(authorize(agent, action).allowed).toBe(false);
      expect(authorize(capture, action).allowed).toBe(false);
    }
    const withoutRecentAuth = health.filter((a) => !a.recentAuth).map((a) => a.name);
    expect(withoutRecentAuth.sort()).toEqual([
      "health.intake.record",
      "health.shopping.add",
      "health.shopping.clear",
      "health.shopping.done",
      // Listes par magasin (ADR 0080) : comme la liste, sans connexion récente.
      "health.shopping.list.aisles",
      "health.shopping.list.create",
      "health.shopping.list.link",
      "health.shopping.list.remove",
      "health.shopping.list.rename",
      "health.shopping.move",
      "health.shopping.remove",
      "health.slot.confirm",
      // « Pas ce soir » comme « C'est pris » : un créneau, aucun nom (plan unique 20).
      "health.slot.skip",
    ]);
  });

  it("mails : l'IA prépare et range seule ; envoyer attend Alex ; corriger le tri lui est interdit", () => {
    for (const name of ["mail.handled.set", "mail.archive", "mail.draft.save", "mail.triage.requeue"] as const) {
      expect(authorize(agent, getAction(name)).allowed).toBe(true);
    }
    expect(authorize(agent, getAction("mail.reply.send"))).toEqual({
      allowed: false,
      reason: "mail.reply.send demande la validation d'Alex",
    });
    expect(authorize(agent, getAction("mail.triage.correct"))).toEqual({
      allowed: false,
      reason: "mail.triage.correct est interdit aux agents",
    });
  });

  it("CRM et Maison : ce qui touche iCloud ou un réglage attend Alex", () => {
    for (const name of [
      "crm.person.create",
      "crm.person.update",
      "crm.person.delete",
      "crm.address_book.update",
      "home.settings.update",
    ] as const) {
      expect(authorize(agent, getAction(name)).allowed).toBe(false);
    }
    for (const name of ["crm.interaction.add", "crm.relationship.add", "home.favorite.set", "home.refresh"] as const) {
      expect(authorize(agent, getAction(name)).allowed).toBe(true);
    }
  });

  it("journal : une IA n'écrit jamais l'entrée d'Alex et ne coche pas ses habitudes", () => {
    for (const name of ["journal.entry.save", "journal.habit.check"] as const) {
      expect(authorize(agent, getAction(name))).toEqual({ allowed: false, reason: `${name} est interdit aux agents` });
    }
    expect(authorize(agent, getAction("journal.day.capture")).allowed).toBe(true);
  });

  it("notes, voyages, Hall of Fame : écrire et préparer seule, retirer sur validation", () => {
    for (const name of [
      "notes.note.create",
      "notes.note.update",
      "travel.trip.create",
      "travel.stop.add",
      "hof.ticket.create",
      "hof.bucket.add",
    ] as const) {
      expect(authorize(agent, getAction(name)).allowed).toBe(true);
    }
    const removals = listActions().filter((a) => ["notes", "voyages", "hall-of-fame"].includes(a.module) && a.effect === "delete");
    expect(removals.length).toBeGreaterThan(5);
    for (const action of removals) expect(action.agents).toBe("validation");
  });

  it("sport : une IA prépare comme un coach, mais ne déclare jamais une séance à la place d'Alex", () => {
    for (const name of ["sport.routine.create", "sport.skill.create", "sport.equipment.save", "sport.maintenance.add"] as const) {
      expect(authorize(agent, getAction(name)).allowed).toBe(true);
    }
    for (const name of ["sport.workout.create", "sport.workout.confirm", "sport.workout.dismiss"] as const) {
      expect(authorize(agent, getAction(name))).toEqual({ allowed: false, reason: `${name} est interdit aux agents` });
    }
    expect(authorize(agent, getAction("sport.goal.create")).allowed).toBe(false);
  });

  it("inventaire : ranger et compléter seule ; prêt, achat déclaré, rangement complet et retraits sur validation", () => {
    for (const name of [
      "inventory.object.create",
      "inventory.book.create",
      "inventory.shelf.place",
      "inventory.wish.create",
      "inventory.consumable.create",
      "inventory.consumable.move",
      "inventory.lodging.set",
    ] as const) {
      expect(authorize(agent, getAction(name)).allowed).toBe(true);
    }
    for (const name of [
      "inventory.loan.open",
      "inventory.wish.obtain",
      "inventory.shelving.apply",
      "inventory.object.remove",
      "inventory.consumable.remove",
      "inventory.lodging.adopt",
    ] as const) {
      expect(getAction(name).agents).toBe("validation");
    }
  });

  it("homestead : l'IA travaille comme un architecte ; valider ses propositions lui est interdit", () => {
    for (const name of ["homestead.space.create", "homestead.part.create", "homestead.line.create", "homestead.find.capture"] as const) {
      expect(authorize(agent, getAction(name)).allowed).toBe(true);
    }
    expect(authorize(agent, getAction("homestead.find.accept"))).toEqual({
      allowed: false,
      reason: "homestead.find.accept est interdit aux agents",
    });
    for (const name of [
      "homestead.criteria.save",
      "homestead.terrain.update",
      "homestead.maintenance.done",
      "sport.maintenance_done",
    ] as const) {
      expect(getAction(name).agents).toBe("validation");
    }
  });

  it("le jeton « Homestead » ne permet que de déposer une trouvaille", () => {
    const homestead: Principal = { kind: "token", scope: "homestead", tokenId: "00000000-0000-4000-8000-000000000001" };
    expect(
      listActions()
        .filter((a) => authorize(homestead, a).allowed)
        .map((a) => a.name),
    ).toEqual(["homestead.find.capture"]);
  });

  it("organisation : créer un projet et relier seule ; régler SYLAS ou automatiser attend Alex", () => {
    for (const name of ["tasks.project.create", "items.link", "notes.quote.create", "hub.request.status"] as const) {
      expect(authorize(agent, getAction(name)).allowed).toBe(true);
    }
    for (const name of ["tasks.template.create", "tasks.category.create", "contexts.create", "modules.enable", "hub.task.close"] as const) {
      expect(getAction(name).agents).toBe("validation");
    }
  });

  it("proches : seul Alex invite, ouvre un espace ou retire un accès, avec une connexion récente", () => {
    const actions = listActions().filter((a) => a.name.startsWith("members."));
    expect(actions.map((a) => a.name).sort()).toEqual([
      "members.invitation.revoke",
      "members.invite",
      "members.remove",
      "members.spaces.set",
    ]);
    for (const action of actions) {
      expect(action.agents).toBe("forbidden");
      expect(action.recentAuth).toBe(true);
      for (const principal of [agent, member, capture]) expect(authorize(principal, action).allowed).toBe(false);
    }
  });

  it("l'acteur du journal suit qui agit", () => {
    expect(actorOf(owner)).toBe("owner");
    expect(actorOf(capture)).toBe("owner");
    expect(actorOf(agent)).toBe("ai");
    expect(actorOf(worker)).toBe("worker");
    expect(actorOf(member)).toBe("member:proche");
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
