import { describe, expect, it } from "vitest";
import { offlineOperationSchema } from "@/actions/offline";
import {
  dropConflict,
  emptyState,
  offlineView,
  queueEventCreate,
  queueNoteCreate,
  queueTaskCreate,
  queueTaskUpdate,
  reapplyConflict,
  settle,
  withSnapshot,
  type OfflineState,
} from "@/domains/offline/queue";
import type { OfflineSnapshot } from "@/domains/offline/snapshot";

/** La file d'attente hors ligne (lot 19) : pure, donc éprouvée sans navigateur ni base. */
const TASK = "11111111-1111-4111-8111-111111111111";
let counter = 0;
const stamp = () => ({ id: `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`, now: new Date("2026-12-17T10:00:00Z") });

const snapshot: OfflineSnapshot = {
  at: "2026-12-17T09:00:00.000Z",
  today: "2026-12-17",
  tasks: [{ id: TASK, title: "Écrire au notaire", status: "todo", dueOn: null, plannedOn: null, contextLabel: null, version: "100" }],
  events: [],
  notes: [],
  contexts: [{ id: "perso", label: "Perso" }],
};
const base = (): OfflineState => withSnapshot(emptyState(), snapshot);

describe("file d'attente hors ligne", () => {
  it("produit des opérations que le serveur accepte", () => {
    let state = base();
    state = queueTaskCreate(state, { title: "Pain", dueOn: "2026-12-18", contextId: "perso" }, stamp());
    state = queueTaskUpdate(state, TASK, { status: "done" }, stamp());
    state = queueEventCreate(state, { title: "Café", startDate: "2026-12-19", startTime: "09:30", durationMinutes: 30 }, stamp());
    state = queueNoteCreate(state, { title: "Idée", text: "Une ligne" }, stamp());
    expect(state.pending).toHaveLength(4);
    for (const op of state.pending) expect(offlineOperationSchema.safeParse(op).success).toBe(true);
  });

  it("fusionne deux modifications de la même tâche, sur la version vue au départ", () => {
    let state = queueTaskUpdate(base(), TASK, { title: "Notaire" }, stamp());
    const first = state.pending[0]!.id;
    state = queueTaskUpdate(state, TASK, { status: "done" }, stamp());
    expect(state.pending).toHaveLength(1);
    expect(state.pending[0]).toMatchObject({ baseVersion: "100", input: { title: "Notaire", status: "done" } });
    expect(state.pending[0]!.id).not.toBe(first);
  });

  it("corrige une tâche créée hors ligne au lieu de la modifier, et l'oublie si on la coche", () => {
    let state = queueTaskCreate(base(), { title: "Brouillon" }, stamp());
    const id = state.pending[0]!.id;
    state = queueTaskUpdate(state, id, { title: "Propre", dueOn: "2026-12-20" }, stamp());
    expect(state.pending).toEqual([expect.objectContaining({ action: "tasks.create", input: { title: "Propre", dueOn: "2026-12-20" } })]);
    expect(queueTaskUpdate(state, id, { status: "done" }, stamp()).pending).toEqual([]);
  });

  it("montre la copie plus ce qui attend", () => {
    let state = queueTaskCreate(base(), { title: "Pain", contextId: "perso" }, stamp());
    state = queueTaskUpdate(state, TASK, { status: "done" }, stamp());
    state = queueEventCreate(state, { title: "Toute la journée", startDate: "2026-12-19" }, stamp());
    const view = offlineView(state);
    expect(view.tasks[0]).toMatchObject({ title: "Pain", contextLabel: "Perso", pending: true });
    expect(view.tasks.find((t) => t.id === TASK)).toMatchObject({ status: "done", pending: true });
    expect(view.events[0]).toMatchObject({ allDay: true, pending: true });
  });

  it("range les réponses : appliquée sortie, conflit à trancher, refus noté, le reste attend", () => {
    let state = queueTaskCreate(base(), { title: "A" }, stamp());
    state = queueTaskUpdate(state, TASK, { title: "B" }, stamp());
    state = queueNoteCreate(state, { title: "C", text: "" }, stamp());
    const [created, updated, note] = state.pending;
    state = queueTaskCreate(state, { title: "Ajoutée pendant l'envoi" }, stamp());
    state = settle(state, [
      { id: created!.id, outcome: "applied", itemId: TASK },
      { id: updated!.id, outcome: "conflict", itemId: TASK, serverVersion: "200", message: "changée ailleurs" },
      { id: note!.id, outcome: "rejected", itemId: null, message: "données invalides" },
    ]);
    expect(state.pending.map((op) => op.input.title)).toEqual(["Ajoutée pendant l'envoi"]);
    expect(state.conflicts).toEqual([expect.objectContaining({ serverVersion: "200" })]);
    expect(state.refused).toEqual([expect.objectContaining({ message: "données invalides" })]);

    const reapplied = reapplyConflict(state, 0, stamp());
    expect(reapplied.conflicts).toEqual([]);
    expect(reapplied.pending.at(-1)).toMatchObject({ action: "tasks.update", baseVersion: "200", input: { title: "B" } });
    expect(dropConflict(state, 0).conflicts).toEqual([]);
  });
});
