/**
 * Chevauchements acceptés (plan unique 15). Deux moments qui se chevauchent
 * alertent, sauf si Alex a dit « Garder les deux cette fois » pour CETTE paire
 * précise : la paire est désignée par ses deux occurrences, heures comprises.
 * Changer l'heure de l'un des deux, c'est une autre paire, qui alerte à
 * nouveau ; un troisième rendez-vous par-dessus alerte aussi, car l'accord ne
 * libère pas le créneau. Pur : la base garde seulement les clés acceptées.
 */
export type Slot = {
  kind: "event" | "task";
  id: string;
  title: string;
  start: Date;
  end: Date;
  /** Une activité qui se décale facilement (séance de salle, habitude) : l'alerte reste discrète. */
  flexible: boolean;
  cancelled?: boolean;
  allDay?: boolean;
};

export type Overlap = {
  a: Slot;
  b: Slot;
  /** Clé de la paire (triée), celle que « Garder les deux cette fois » enregistre. */
  key: string;
  accepted: boolean;
  /** Au moins l'un des deux est flexible : un avertissement discret plutôt qu'une alerte. */
  flexible: boolean;
};

/** Une occurrence précise : sorte, élément, et ses deux heures (une date d'une série a la sienne). */
export function slotKey(slot: Pick<Slot, "kind" | "id" | "start" | "end">): string {
  return `${slot.kind}:${slot.id}@${slot.start.toISOString()}/${slot.end.toISOString()}`;
}

/** La paire, dans un ordre fixe : accepter A avec B, c'est accepter B avec A. */
export function pairKey(a: string, b: string): string {
  return [a, b].sort().join("|");
}

const KEY = /^(event|task):[0-9a-f-]{36}@\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Vrai pour une clé d'occurrence bien formée (rien d'autre n'entre en base). */
export function isSlotKey(key: string): boolean {
  return KEY.test(key);
}

/** Les paires qui se chevauchent, chacune dite acceptée ou non (une journée entière ou un annulé ne gêne pas). */
export function findOverlaps(slots: readonly Slot[], accepted: ReadonlySet<string>): Overlap[] {
  const timed = slots.filter((s) => !s.allDay && !s.cancelled && s.end > s.start).sort((x, y) => x.start.getTime() - y.start.getTime());
  const result: Overlap[] = [];
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      const a = timed[i]!;
      const b = timed[j]!;
      if (b.start.getTime() >= a.end.getTime()) break;
      // La même occurrence vue deux fois (une tâche et son créneau, par exemple) n'est pas un chevauchement.
      if (a.kind === b.kind && a.id === b.id && a.start.getTime() === b.start.getTime()) continue;
      const key = pairKey(slotKey(a), slotKey(b));
      result.push({ a, b, key, accepted: accepted.has(key), flexible: a.flexible || b.flexible });
    }
  }
  return result;
}
