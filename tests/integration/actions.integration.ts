import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { withTransaction } from "@/lib/db";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * La couche d'actions (ADR 0045, lot 15) contre une vraie base : une seule
 * transaction par action, refus inscrits au journal, entrée validée avant
 * tout, jeton de capture limité à sa portée.
 */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("actions");
});

afterAll(async () => {
  await db?.drop();
});

const countTasks = async (title: string) =>
  Number((await db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM items WHERE title = $1`, [title])).rows[0]!.n);

describe("runAction", () => {
  it("exécute l'action d'Alex : écriture, événement et audit", async () => {
    const task = await runAction(db.pool, { kind: "owner" }, "tasks.create", { title: "Renouveler l'assurance (essai)" });
    expect(task.title).toBe("Renouveler l'assurance (essai)");
    const events = await db.pool.query(`SELECT actor FROM events WHERE item_id = $1 AND type = 'item.created'`, [task.id]);
    expect(events.rows).toEqual([{ actor: "owner" }]);
  });

  it("annule tout si l'action échoue en route : la tâche n'existe pas sans son lien", async () => {
    await expect(
      runAction(db.pool, { kind: "owner" }, "tasks.create", {
        title: "Tâche orpheline (essai)",
        link: { itemId: "00000000-0000-4000-8000-000000000001", relation: "prepares" },
      }),
    ).rejects.toBeTruthy();
    expect(await countTasks("Tâche orpheline (essai)")).toBe(0);
  });

  it("s'exécute dans la transaction de l'appelant", async () => {
    await expect(
      withTransaction(db.pool, async (client) => {
        await runAction(client, { kind: "owner" }, "tasks.create", { title: "Dans une transaction (essai)" });
        throw new Error("l'appelant renonce");
      }),
    ).rejects.toThrow("l'appelant renonce");
    expect(await countTasks("Dans une transaction (essai)")).toBe(0);
  });

  it("refuse une entrée invalide sans rien écrire", async () => {
    await expect(runAction(db.pool, { kind: "owner" }, "tasks.create", { title: "" })).rejects.toMatchObject({ name: "ZodError" });
  });

  it("inscrit un refus au journal, sans rien exécuter", async () => {
    const task = await runAction(db.pool, { kind: "owner" }, "tasks.create", { title: "À placer (essai)" });
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "tasks.plan", {
        id: task.id,
        slot: { date: "2027-01-04", time: "10:00", durationMinutes: 30 },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      runAction(db.pool, { kind: "member", userId: "proche", spaces: [] }, "tasks.archive", { id: task.id }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const denied = (await listAudit(db.pool, { limit: 20 })).filter((a) => a.action === "action.denied");
    expect(denied.map((a) => [a.actor, a.details])).toEqual(
      expect.arrayContaining([
        ["ai", expect.objectContaining({ action: "tasks.plan", principal: "agent" })],
        ["member:proche", expect.objectContaining({ action: "tasks.archive", principal: "member" })],
      ]),
    );
    const planned = await db.pool.query(`SELECT 1 FROM events WHERE item_id = $1 AND type <> 'item.created'`, [task.id]);
    expect(planned.rowCount).toBe(0);
  });

  it("un jeton de capture ajoute « à trier », jamais autre chose", async () => {
    const capture = { kind: "token", scope: "capture", tokenId: "00000000-0000-4000-8000-000000000002" } as const;
    const task = await runAction(db.pool, capture, "tasks.capture", { text: "Appeler le garage (essai)", via: "shortcut", status: "todo" });
    expect(task.status).toBe("inbox");
    await expect(runAction(db.pool, capture, "tasks.archive", { id: task.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("modules passés aux actions (lot 15, 2e partie)", () => {
  const keyring = parseKeyring(`test:${generateKey()}`);
  const owner = { kind: "owner" } as const;
  const agent = { kind: "agent", agentId: "assistant" } as const;

  it("une échéance récurrente laisse son événement à chaque geste, sans son titre", async () => {
    const deadline = await runAction(db.pool, owner, "tasks.deadline.create", {
      title: "Contrôle technique (essai)",
      firstDueOn: "2027-03-01",
      recurrence: "FREQ=YEARLY",
    });
    await runAction(db.pool, owner, "tasks.deadline.update", {
      id: deadline.id,
      deadline: { title: "Contrôle technique (essai)", firstDueOn: "2027-04-01", recurrence: "FREQ=YEARLY" },
    });
    await runAction(db.pool, owner, "tasks.deadline.delete", { id: deadline.id });
    const events = await db.pool.query<{ actor: string; payload: { action: string } }>(
      `SELECT actor, payload FROM events WHERE type = 'deadline.changed' AND payload->>'deadlineId' = $1 ORDER BY id`,
      [deadline.id],
    );
    expect(events.rows.map((e) => [e.actor, e.payload.action])).toEqual([
      ["owner", "created"],
      ["owner", "updated"],
      ["owner", "deleted"],
    ]);
    expect(JSON.stringify(events.rows)).not.toContain("Contrôle technique");
  });

  it("la santé chiffre avec le trousseau prêté par la porte, et refuse toute IA", async () => {
    const input = { kind: "supplement", name: "Complément Fictif (essai)", discreet: true, times: ["08:00"] };
    await expect(runAction(db.pool, owner, "health.treatment.create", input)).rejects.toThrow(/trousseau/);
    const { id } = await runAction(db.pool, owner, "health.treatment.create", input, {}, { keyring: () => keyring });
    const row = await db.pool.query<{ name_enc: string }>(`SELECT name_enc FROM health_treatments WHERE item_id = $1`, [id]);
    expect(row.rows[0]!.name_enc).not.toContain("Complément Fictif");

    await expect(
      runAction(db.pool, agent, "health.treatment.restock", { id, quantity: 30 }, {}, { keyring: () => keyring }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const denied = (await listAudit(db.pool, { limit: 20 })).filter((a) => a.action === "action.denied");
    expect(
      denied.some(
        (a) => a.details?.action === "health.treatment.restock" && a.details?.reason === "health.treatment.restock est interdit aux agents",
      ),
    ).toBe(true);
  });

  it("budget : un coût fixe proposé par une IA attend Alex ; le plafond lui est interdit", async () => {
    const cost = { label: "Stockage (essai)", kind: "storage", monthlyEur: 1.5 };
    await expect(runAction(db.pool, agent, "budget.fixed_cost.create", cost)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(runAction(db.pool, agent, "budget.settings.update", { monthlyCapEur: 999 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const { id } = await runAction(db.pool, owner, "budget.fixed_cost.create", cost);
    await runAction(db.pool, owner, "budget.fixed_cost.update", { id, patch: { active: false } });
    const row = await db.pool.query<{ active: boolean }>(`SELECT active FROM budget_fixed_costs WHERE id = $1`, [id]);
    expect(row.rows[0]!.active).toBe(false);
  });
});

describe("CRM et Maison par les actions (lot 15, 3e partie)", () => {
  const owner = { kind: "owner" } as const;
  const agent = { kind: "agent", agentId: "assistant" } as const;

  it("une IA note un échange seule, mais ne crée pas de fiche dans les contacts sans Alex", async () => {
    await expect(runAction(db.pool, agent, "crm.person.create", { givenName: "Camille", familyName: "Exemple" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const person = await runAction(db.pool, owner, "crm.person.create", { givenName: "Camille", familyName: "Exemple", inICloud: false });
    const interaction = await runAction(db.pool, agent, "crm.interaction.add", {
      personId: person.id,
      kind: "call",
      occurredAt: "2026-12-15T10:00:00Z",
      note: "Appel de suivi (essai)",
    });
    await expect(runAction(db.pool, agent, "crm.interaction.delete", { id: interaction.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await runAction(db.pool, owner, "crm.interaction.delete", { id: interaction.id });
    const notes = await db.pool.query(`SELECT 1 FROM crm_interactions WHERE person_item_id = $1`, [person.id]);
    expect(notes.rowCount).toBe(0);
  });

  it("la page Maison : relire seule, régler sur validation", async () => {
    expect(await runAction(db.pool, agent, "home.refresh", {})).toEqual({ connected: false });
    await expect(runAction(db.pool, agent, "home.plan.update", { width: 12, depth: 10 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await runAction(db.pool, owner, "home.plan.update", { width: 12, depth: 10 });
    const events = await db.pool.query(`SELECT actor FROM events WHERE type = 'homestead.plan_changed' ORDER BY id DESC LIMIT 1`);
    expect(events.rows).toEqual([{ actor: "owner" }]);
  });
});

describe("notes, voyages, journal et Hall of Fame par les actions (lot 15, 4e partie)", () => {
  const keyring = parseKeyring(`test:${generateKey()}`);
  const owner = { kind: "owner" } as const;
  const agent = { kind: "agent", agentId: "assistant" } as const;

  it("une IA écrit une note et prépare un voyage seule ; retirer attend Alex", async () => {
    const note = await runAction(db.pool, agent, "notes.note.create", { title: "Idées pour le club (essai)" });
    await runAction(db.pool, agent, "notes.note.update", { id: note.id, patch: { title: "Idées pour le club, suite (essai)" } });
    await expect(runAction(db.pool, agent, "notes.note.remove", { id: note.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const trip = await runAction(db.pool, agent, "travel.trip.create", { title: "Week-end (essai)" });
    await expect(runAction(db.pool, agent, "travel.trip.remove", { id: trip.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const actors = await db.pool.query<{ actor: string }>(`SELECT DISTINCT actor FROM events WHERE item_id = ANY($1::uuid[])`, [
      [note.id, trip.id],
    ]);
    expect(actors.rows).toEqual([{ actor: "ai" }]);
  });

  it("le journal n'est écrit que par Alex, chiffré, et jamais coché par une IA", async () => {
    const entry = { day: "2026-12-14", entry: { text: "Une bonne journée (essai)", mood: 4 } };
    await expect(runAction(db.pool, agent, "journal.entry.save", entry, {}, { keyring: () => keyring })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const saved = await runAction(db.pool, owner, "journal.entry.save", entry, {}, { keyring: () => keyring });
    expect(saved.mood).toBe(4);
    const raw = await db.pool.query(`SELECT * FROM journal_entries WHERE day = $1`, ["2026-12-14"]);
    expect(JSON.stringify(raw.rows)).not.toContain("bonne journée");
    const habit = await runAction(db.pool, owner, "journal.habit.create", { name: "Marcher (essai)" });
    await expect(
      runAction(db.pool, agent, "journal.habit.check", { id: habit.id, check: { day: "2026-12-14", done: true } }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("Hall of Fame : une idée de bucket list seule, la cocher attend Alex", async () => {
    const item = await runAction(db.pool, agent, "hof.bucket.add", { title: "Voir une aurore boréale (essai)" });
    await expect(runAction(db.pool, agent, "hof.bucket.update", { id: item.id, done: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await runAction(db.pool, owner, "hof.bucket.update", { id: item.id, done: true });
    const row = await db.pool.query<{ done: boolean }>(`SELECT (metadata->>'done')::boolean AS done FROM items WHERE id = $1`, [item.id]);
    expect(row.rows[0]!.done).toBe(true);
  });
});

describe("sport et inventaire par les actions (lot 15, 5e partie)", () => {
  const owner = { kind: "owner" } as const;
  const agent = { kind: "agent", agentId: "assistant" } as const;

  it("une IA prépare la rotation seule, mais ne déclare jamais une séance à la place d'Alex", async () => {
    const routine = await runAction(db.pool, agent, "sport.routine.create", { name: "Haut du corps (essai)" });
    await runAction(db.pool, agent, "sport.routine.update", { id: routine.id, routine: { name: "Haut du corps, version 2 (essai)" } });
    await expect(runAction(db.pool, agent, "sport.routine.archive", { id: routine.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const workout = { sport: "running" as const, day: "2026-12-14", time: "18:00", durationMinutes: 45 };
    await expect(runAction(db.pool, agent, "sport.workout.create", workout)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const { id } = await runAction(db.pool, owner, "sport.workout.create", workout);
    const events = await db.pool.query<{ actor: string }>(`SELECT DISTINCT actor FROM events WHERE item_id = $1`, [id]);
    expect(events.rows).toEqual([{ actor: "owner" }]);
  });

  it("une IA range un objet seule ; un prêt et un retrait attendent Alex ; une photo passe par l'action", async () => {
    const object = await runAction(db.pool, agent, "inventory.object.create", { name: "Perceuse (essai)" });
    await expect(
      runAction(db.pool, agent, "inventory.loan.open", { itemId: object.id, loan: { personName: "Voisin" } }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(runAction(db.pool, agent, "inventory.object.remove", { id: object.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(runAction(db.pool, owner, "inventory.object.photo", { id: object.id, bytes: "pas un fichier" })).rejects.toMatchObject({
      name: "ZodError",
    });
    await expect(
      runAction(db.pool, owner, "inventory.object.photo", { id: object.id, bytes: Buffer.from("pas une image") }),
    ).rejects.toThrow();
  });
});

describe("homestead par les actions (lot 15, 6e partie)", () => {
  const agent = { kind: "agent", agentId: "assistant" } as const;

  it("le Raccourci dépose une trouvaille « à trier », sans rien pouvoir d'autre", async () => {
    const token = { kind: "token", scope: "homestead", tokenId: "00000000-0000-4000-8000-000000000003" } as const;
    const find = await runAction(db.pool, token, "homestead.find.capture", { input: "un four à pain en pierre (essai)", via: "voice" });
    expect(find.created).toBe(true);
    await expect(runAction(db.pool, token, "homestead.find.remove", { id: find.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const events = await db.pool.query<{ actor: string }>(`SELECT DISTINCT actor FROM events WHERE item_id = $1`, [find.id]);
    expect(events.rows).toEqual([{ actor: "owner" }]);
  });

  it("une IA dessine un espace seule ; le retirer et changer les critères attendent Alex", async () => {
    const space = await runAction(db.pool, agent, "homestead.space.create", { name: "Atelier (essai)" });
    await runAction(db.pool, agent, "homestead.space.update", { id: space.id, patch: { notes: "Près du garage (essai)" } });
    await expect(runAction(db.pool, agent, "homestead.space.remove", { id: space.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      runAction(db.pool, agent, "homestead.criteria.save", { maxPrice: null, minSurface: null, alertSenders: [] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("organisation par les actions (lot 15, 7e partie)", () => {
  const owner = { kind: "owner" } as const;
  const agent = { kind: "agent", agentId: "assistant" } as const;

  it("un lien créé par une IA laisse son événement et son audit ; le défaire attend Alex", async () => {
    const a = await runAction(db.pool, owner, "tasks.create", { title: "Préparer la réunion (essai)" });
    const b = await runAction(db.pool, owner, "tasks.create", { title: "Réserver la salle (essai)" });
    const { link, created } = await runAction(db.pool, agent, "items.link", { fromItemId: a.id, toItemId: b.id });
    expect(created).toBe(true);
    const audited = (await listAudit(db.pool, { limit: 50 })).find((e) => e.action === "items.link_created" && e.target === link.id);
    expect(audited?.actor).toBe("ai");
    await expect(runAction(db.pool, agent, "items.unlink", { id: link.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await runAction(db.pool, owner, "items.unlink", { id: link.id });
  });

  it("une catégorie et un modèle de tâches laissent leur événement, sans leur nom", async () => {
    await runAction(db.pool, owner, "tasks.category.create", { id: "essai-categorie", label: "Catégorie d'essai" });
    const template = await runAction(db.pool, owner, "tasks.template.create", {
      name: "Avant un match (essai)",
      keywords: ["match"],
      steps: [{ title: "Charger les fauteuils (essai)", offsetDays: -1 }],
    });
    await runAction(db.pool, owner, "tasks.template.enable", { id: template.id, enabled: false });
    await runAction(db.pool, owner, "tasks.template.delete", { id: template.id });
    const events = await db.pool.query<{ type: string; payload: { action: string } }>(
      `SELECT type, payload FROM events WHERE type IN ('task_category.changed', 'task_template.changed') ORDER BY id`,
    );
    expect(events.rows.map((e) => `${e.type}:${e.payload.action}`)).toEqual([
      "task_category.changed:created",
      "task_template.changed:created",
      "task_template.changed:disabled",
      "task_template.changed:deleted",
    ]);
    expect(JSON.stringify(events.rows)).not.toMatch(/Catégorie d'essai|match|fauteuils/);
  });
});
