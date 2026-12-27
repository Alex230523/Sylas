import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { archiveTask, getTask, setTaskStatus } from "@/domains/tasks/tasks";
import { mergePreview } from "@/domains/travel/place-merge";
import { tripChecklist } from "@/domains/travel/trips";
import { MAX_WISH_TASKS, wishTasks } from "@/domains/travel/wish-extras";
import { setModuleEnabled } from "@/lib/modules/settings";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Tâches d'un souhait, contre une vraie base : de vraies tâches reliées au lieu, qui rejoignent la checklist du
 * voyage quand le souhait en devient un, et qui suivent la fiche gardée à la fusion de deux lieux. Lieux fictifs.
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const run = <N extends Parameters<typeof runAction>[2]>(name: N, input: unknown) => runAction(db.pool, owner, name, input as never);
const wish = async (name: string) => (await run("travel.wish.create", { name })).id as string;
const add = async (id: string, title: string, dueOn?: string) =>
  (await run("travel.wish.task.add", { id, task: { title, dueOn } })).id as string;

beforeAll(async () => {
  db = await createTestDatabase("atlas_souhaits_taches");
});
afterAll(async () => {
  await db?.drop();
});

describe("tâches d'un souhait", () => {
  let place = "";
  let visa = "";
  let guide = "";

  it("crée de vraies tâches, reliées au lieu : ouvertes d'abord, par échéance", async () => {
    place = await wish("Nord Fictif");
    guide = await add(place, "  Lire le guide  ");
    visa = await add(place, "Demander le visa", "2027-03-01");
    expect(await wishTasks(db.pool, place)).toEqual([
      { id: visa, title: "Demander le visa", dueOn: "2027-03-01", done: false },
      { id: guide, title: "Lire le guide", dueOn: null, done: false },
    ]);
    // Une tâche comme les autres, dans le contexte personnel.
    expect(await getTask(db.pool, visa)).toMatchObject({ title: "Demander le visa", status: "todo", dueOn: "2027-03-01" });
  });

  it("refuse un titre vide, une date fausse, un lieu qui n'est pas un souhait, un lieu inconnu", async () => {
    await expect(add(place, "   ")).rejects.toThrow();
    await expect(add(place, "Réserver", "2027-02-30")).rejects.toThrow();
    const plain = (await run("travel.place.create", { name: "Quai Fictif" })).id as string;
    await expect(add(plain, "Réserver")).rejects.toThrow(/pas dans tes souhaits/);
    await expect(add("00000000-0000-4000-8000-000000000001", "Réserver")).rejects.toThrow(/introuvable/);
    expect(await wishTasks(db.pool, place)).toHaveLength(2);
  });

  it("une tâche faite reste listée, après les autres ; une tâche retirée ne l'est plus", async () => {
    await setTaskStatus(db.pool, visa, "done", "owner");
    expect((await wishTasks(db.pool, place))!.map((t) => [t.title, t.done])).toEqual([
      ["Lire le guide", false],
      ["Demander le visa", true],
    ]);
    const gone = await add(place, "À retirer");
    await archiveTask(db.pool, gone, "owner");
    expect((await wishTasks(db.pool, place))!.map((t) => t.title)).not.toContain("À retirer");
  });

  it("module Tâches éteint : rien n'est lu, rien ne s'ajoute", async () => {
    await setModuleEnabled(db.pool, "taches", false, "owner");
    expect(await wishTasks(db.pool, place)).toBeNull();
    await expect(add(place, "Réserver")).rejects.toThrow(/Tâches est éteint/);
    await setModuleEnabled(db.pool, "taches", true, "owner");
  });

  it("le souhait devenu un voyage : ses tâches encore ouvertes sont dans la checklist du voyage, pas celles déjà faites", async () => {
    const tripId = (await run("travel.wish.plan", { id: place, plan: {} })).id as string;
    expect((await tripChecklist(db.pool, tripId)).map((t) => t.title)).toEqual(["Lire le guide"]);
    // Elles restent reliées au lieu : la fiche garde le fil.
    expect((await wishTasks(db.pool, place))!.map((t) => t.title)).toEqual(["Lire le guide", "Demander le visa"]);
  });

  it("pas plus de trente tâches ouvertes par souhait", async () => {
    const full = await wish("Ouest Fictif");
    for (let i = 0; i < MAX_WISH_TASKS; i++) await add(full, `Tâche ${i + 1}`);
    await expect(add(full, "De trop")).rejects.toThrow(/30 tâches ouvertes/);
  });
});

describe("tâches d'un souhait à la fusion de deux lieux", () => {
  it("elles suivent la fiche gardée, que son souhait soit repris ou non, et l'aperçu les compte", async () => {
    const keep = await wish("Pont Fictif");
    const other = await wish("Pont Fictif");
    await add(keep, "Tâche de la fiche gardée");
    await add(other, "Tâche de la fiche absorbée");
    expect(await mergePreview(db.pool, keep, other)).toMatchObject({ tasks: 1, wish: "kept" });
    await run("travel.place.merge", { id: keep, merge: { otherId: other } });
    expect((await wishTasks(db.pool, keep))!.map((t) => t.title).sort()).toEqual([
      "Tâche de la fiche absorbée",
      "Tâche de la fiche gardée",
    ]);
    expect(await wishTasks(db.pool, other)).toEqual([]);
  });
});
