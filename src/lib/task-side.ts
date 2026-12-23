import { addDays } from "./time";

type SideTask = {
  id: string;
  title: string;
  contextLabel: string | null;
  contextColor: string | null;
  dueOn: string | null;
  waitingFor: string | null;
  recurrence: string | null;
};

export type TaskSide = {
  /** Les tâches actives par casquette, de la plus chargée à la moins chargée. */
  byContext: { label: string; color: string | null; count: number }[];
  waiting: { id: string; title: string; waitingFor: string | null }[];
  waitingTotal: number;
  /** Les tâches répétées dont la prochaine échéance tombe dans les sept jours. */
  recurring: { id: string; title: string; dueOn: string; recurrence: string }[];
};

/**
 * La colonne de droite de la page Tâches (style Givre, maquette validée) : trois lectures des
 * mêmes tâches, sans rien calculer de neuf. `active` : les tâches ouvertes ; `waiting` : celles
 * qui attendent quelqu'un.
 */
export function taskSide(active: readonly SideTask[], waiting: readonly SideTask[], today: string): TaskSide {
  const contexts = new Map<string, { label: string; color: string | null; count: number }>();
  for (const task of active) {
    const label = task.contextLabel ?? "Sans casquette";
    const entry = contexts.get(label) ?? { label, color: task.contextColor, count: 0 };
    entry.count += 1;
    contexts.set(label, entry);
  }
  const until = addDays(today, 6);
  return {
    byContext: [...contexts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "fr")).slice(0, 6),
    waiting: waiting.slice(0, 4).map((t) => ({ id: t.id, title: t.title, waitingFor: t.waitingFor })),
    waitingTotal: waiting.length,
    recurring: active
      .filter((t): t is SideTask & { dueOn: string; recurrence: string } =>
        Boolean(t.recurrence && t.dueOn && t.dueOn >= today && t.dueOn <= until),
      )
      .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.title.localeCompare(b.title, "fr"))
      .slice(0, 5)
      .map((t) => ({ id: t.id, title: t.title, dueOn: t.dueOn, recurrence: t.recurrence })),
  };
}
