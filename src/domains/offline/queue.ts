import { zonedTimeToInstant } from "@/lib/time";
import type { OfflineEvent, OfflineNote, OfflineSnapshot, OfflineTask } from "./snapshot";

/**
 * La file d'attente hors ligne (lot 19, ADR 0049), côté navigateur : la
 * dernière copie reçue du serveur, les opérations faites depuis, et ce que
 * le serveur a répondu (conflits, refus). Fonctions pures : la page les
 * appelle, le stockage chiffré garde le résultat.
 *
 * Les formes des opérations sont celles que le serveur valide
 * (`offlineOperationSchema`, src/actions/offline.ts) ; un test unitaire passe
 * chaque opération produite ici par ce schéma.
 */
export type TaskCreateOp = {
  id: string;
  createdAt: string;
  action: "tasks.create";
  input: { title: string; dueOn?: string | null; contextId?: string | null };
};
export type TaskUpdateOp = {
  id: string;
  createdAt: string;
  action: "tasks.update";
  itemId: string;
  baseVersion: string;
  input: { title?: string; dueOn?: string | null; status?: "todo" | "done" };
};
export type EventCreateOp = {
  id: string;
  createdAt: string;
  action: "calendar.event.create";
  input: { title: string; startDate: string; startTime?: string | null; durationMinutes?: number | null; location?: string | null };
};
export type NoteCreateOp = { id: string; createdAt: string; action: "notes.note.create"; input: { title: string; text: string } };
export type OfflineOp = TaskCreateOp | TaskUpdateOp | EventCreateOp | NoteCreateOp;

export type OfflineOutcome = {
  id: string;
  outcome: "applied" | "conflict" | "rejected";
  itemId: string | null;
  serverVersion?: string | null;
  message?: string | null;
};

export type OfflineConflict = { op: TaskUpdateOp; serverVersion: string; message: string };
export type OfflineRefusal = { op: OfflineOp; message: string };

export type OfflineState = {
  snapshot: OfflineSnapshot | null;
  pending: OfflineOp[];
  conflicts: OfflineConflict[];
  refused: OfflineRefusal[];
};

/** Assez pour lire ce qui a été refusé, pas assez pour grossir sans fin. */
const MAX_REFUSED = 20;

export function emptyState(): OfflineState {
  return { snapshot: null, pending: [], conflicts: [], refused: [] };
}

type Stamp = { id: string; now: Date };

export function queueTaskCreate(state: OfflineState, input: TaskCreateOp["input"], { id, now }: Stamp): OfflineState {
  return push(state, { id, createdAt: now.toISOString(), action: "tasks.create", input });
}

/**
 * Modifier une tâche. Une tâche créée hors ligne n'a pas encore d'identifiant
 * côté serveur : on corrige sa création (et la cocher l'efface de la file).
 * Deux modifications de la même tâche n'en font qu'une, sous un NOUVEL
 * identifiant : si l'ancienne était déjà partie, le serveur ne confond pas
 * les deux, et la version de départ reste celle qu'Alex a vue.
 */
export function queueTaskUpdate(state: OfflineState, taskId: string, patch: TaskUpdateOp["input"], { id, now }: Stamp): OfflineState {
  const created = state.pending.find((op): op is TaskCreateOp => op.action === "tasks.create" && op.id === taskId);
  if (created) {
    if (patch.status === "done") return { ...state, pending: state.pending.filter((op) => op !== created) };
    const input = { ...created.input };
    if (patch.title !== undefined) input.title = patch.title;
    if (patch.dueOn !== undefined) input.dueOn = patch.dueOn;
    return { ...state, pending: state.pending.map((op) => (op === created ? { ...created, input } : op)) };
  }
  const earlier = state.pending.find((op): op is TaskUpdateOp => op.action === "tasks.update" && op.itemId === taskId);
  const baseVersion = earlier?.baseVersion ?? state.snapshot?.tasks.find((t) => t.id === taskId)?.version;
  if (baseVersion === undefined) return state;
  const op: TaskUpdateOp = {
    id,
    createdAt: now.toISOString(),
    action: "tasks.update",
    itemId: taskId,
    baseVersion,
    input: { ...earlier?.input, ...patch },
  };
  return { ...state, pending: [...state.pending.filter((o) => o !== earlier), op] };
}

export function queueEventCreate(state: OfflineState, input: EventCreateOp["input"], { id, now }: Stamp): OfflineState {
  return push(state, { id, createdAt: now.toISOString(), action: "calendar.event.create", input });
}

export function queueNoteCreate(state: OfflineState, input: NoteCreateOp["input"], { id, now }: Stamp): OfflineState {
  return push(state, { id, createdAt: now.toISOString(), action: "notes.note.create", input });
}

function push(state: OfflineState, op: OfflineOp): OfflineState {
  return { ...state, pending: [...state.pending, op] };
}

/**
 * Range les réponses du serveur. Seules les opérations envoyées sont
 * touchées (par identifiant) : ce qui a été ajouté pendant l'envoi attend le
 * suivant.
 */
export function settle(state: OfflineState, outcomes: readonly OfflineOutcome[]): OfflineState {
  const byId = new Map(outcomes.map((o) => [o.id, o]));
  const conflicts = [...state.conflicts];
  const refused = [...state.refused];
  const pending: OfflineOp[] = [];
  for (const op of state.pending) {
    const outcome = byId.get(op.id);
    if (!outcome) pending.push(op);
    else if (outcome.outcome === "conflict" && op.action === "tasks.update" && outcome.serverVersion) {
      conflicts.push({ op, serverVersion: outcome.serverVersion, message: outcome.message ?? "la tâche a changé ailleurs" });
    } else if (outcome.outcome !== "applied") {
      refused.push({ op, message: outcome.message ?? "opération refusée" });
    }
  }
  return { ...state, pending, conflicts, refused: refused.slice(-MAX_REFUSED) };
}

/** « Réappliquer ma modification » : la même, sur la version que le serveur a maintenant. */
export function reapplyConflict(state: OfflineState, index: number, { id, now }: Stamp): OfflineState {
  const conflict = state.conflicts[index];
  if (!conflict) return state;
  const op: TaskUpdateOp = { ...conflict.op, id, createdAt: now.toISOString(), baseVersion: conflict.serverVersion };
  return { ...state, conflicts: state.conflicts.filter((_, i) => i !== index), pending: [...state.pending, op] };
}

/** « Garder la version du serveur » : la modification est abandonnée. */
export function dropConflict(state: OfflineState, index: number): OfflineState {
  return { ...state, conflicts: state.conflicts.filter((_, i) => i !== index) };
}

export function dismissRefusals(state: OfflineState): OfflineState {
  return { ...state, refused: [] };
}

export function withSnapshot(state: OfflineState, snapshot: OfflineSnapshot): OfflineState {
  return { ...state, snapshot };
}

export type ViewTask = OfflineTask & { pending: boolean };
export type ViewEvent = OfflineEvent & { pending: boolean };
export type ViewNote = OfflineNote & { pending: boolean };

/** Ce que la page montre : la copie du serveur, plus ce qui attend d'y partir. */
export function offlineView(state: OfflineState): { tasks: ViewTask[]; events: ViewEvent[]; notes: ViewNote[] } {
  const snapshot = state.snapshot;
  const contexts = new Map((snapshot?.contexts ?? []).map((c) => [c.id, c.label]));
  const tasks: ViewTask[] = (snapshot?.tasks ?? []).map((t) => ({ ...t, pending: false }));
  const events: ViewEvent[] = (snapshot?.events ?? []).map((e) => ({ ...e, pending: false }));
  const notes: ViewNote[] = (snapshot?.notes ?? []).map((n) => ({ ...n, pending: false }));
  for (const op of state.pending) {
    switch (op.action) {
      case "tasks.create":
        tasks.unshift({
          id: op.id,
          title: op.input.title,
          status: "todo",
          dueOn: op.input.dueOn ?? null,
          plannedOn: null,
          contextLabel: op.input.contextId ? (contexts.get(op.input.contextId) ?? null) : null,
          version: "",
          pending: true,
        });
        break;
      case "tasks.update": {
        const index = tasks.findIndex((t) => t.id === op.itemId);
        const task = tasks[index];
        if (task) tasks[index] = { ...task, ...op.input, pending: true };
        break;
      }
      case "calendar.event.create": {
        const allDay = !op.input.startTime;
        // Heure murale de Bruxelles, comme le serveur la lira à l'envoi : pas celle de l'appareil.
        const start = zonedTimeToInstant(op.input.startDate, op.input.startTime ?? "00:00");
        const minutes = allDay ? 24 * 60 : (op.input.durationMinutes ?? 60);
        events.push({
          id: op.id,
          title: op.input.title,
          start: start.toISOString(),
          end: new Date(start.getTime() + minutes * 60_000).toISOString(),
          allDay,
          location: op.input.location ?? null,
          pending: true,
        });
        break;
      }
      case "notes.note.create":
        notes.unshift({ id: op.id, title: op.input.title, text: op.input.text, updatedAt: op.createdAt, version: "", pending: true });
        break;
    }
  }
  events.sort((a, b) => a.start.localeCompare(b.start));
  return { tasks, events, notes };
}
