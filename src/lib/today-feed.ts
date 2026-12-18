/**
 * Le fil de la journée (plan unique 10) : ses lignes et ce qui se calcule
 * dans le navigateur à chaque demi-minute — le filet « Maintenant », la ligne
 * imminente, ce qui est passé. Pur : la page compose les lignes, le composant
 * les montre, les tests les éprouvent sans base ni navigateur.
 *
 * Passé et réalisé ne se confondent pas : une ligne PASSÉE (son heure est
 * derrière) est grisée ; une ligne RÉALISÉE (tâche faite, prises notées,
 * séance faite) est barrée ; une ligne ANNULÉE est barrée avec son badge.
 */
export type FeedKind = "event" | "task" | "slot" | "parcel" | "sport" | "mail";

export type FeedAction =
  /** Cocher la tâche, sans ouvrir sa fiche. */
  | { kind: "task-done"; taskId: string; label: string }
  /** Noter toutes les prises d'une heure. */
  | { kind: "slot-taken"; date: string; time: string; label: string }
  /** Un lien : rejoindre une visio, suivre un colis, répondre à un mail, commencer. */
  | { kind: "link"; label: string; href: string; external?: boolean };

export type FeedEntry = {
  key: string;
  /** Instant de début (ISO) ; null pour une ligne de la journée sans heure (colis, échéance, séance). */
  start: string | null;
  end: string | null;
  time: string;
  title: string;
  meta: string;
  /** Contexte (casquette) de l'élément, vide s'il n'en a pas. */
  hat: string;
  color: string | null;
  kind: FeedKind;
  /** Réalisé : tâche faite, prises notées, séance faite. */
  done: boolean;
  cancelled: boolean;
  /** Badge à droite : Visio, Colis, Séance, Échéance, Prise, Mail, Annulé, En même temps… */
  tag?: string;
  /** L'action directe de la ligne, à côté d'elle (jamais dans le bouton qui ouvre la fiche). */
  action?: FeedAction;
  href: string;
  hrefLabel: string;
  details: { label: string; value: string }[];
  taskId?: string;
  /**
   * L'habitude que ce rendez-vous fait, cochable d'ici : reliée sur sa fiche, ou seulement SUGGÉRÉE par son titre
   * (« Méditation » → « Méditation 15 min ») — la fenêtre propose alors de la relier (plan unique 03).
   */
  habit?: { id: string; name: string; done: boolean; day: string; suggested?: boolean };
  /** Le rendez-vous lui-même (pour relier l'habitude suggérée). */
  eventId?: string;
  /** Un rendez-vous de vacances : lecture seule ici, le séjour se gère dans Vacances (plan unique 03). */
  vacationHref?: string;
};

/** Une ligne est imminente quand elle commence dans l'heure, ou, à défaut, quand elle est en cours (fond lavande). */
export const IMMINENT_MINUTES = 60;

export type FeedState = {
  /** Index de la ligne devant laquelle passe le filet « Maintenant » ; `entries.length` après la dernière. */
  nowIndex: number;
  imminent: string | null;
  past: Set<string>;
};

/** Ce que l'heure change dans le fil. Les lignes sans heure (journée) restent en tête, jamais passées. */
export function feedState(entries: readonly FeedEntry[], now: Date): FeedState {
  const t = now.getTime();
  const past = new Set(entries.filter((e) => e.end !== null && Date.parse(e.end) <= t).map((e) => e.key));
  // Le filet passe avant la première ligne à heure qui n'a pas encore commencé.
  let nowIndex = entries.findIndex((e) => e.start !== null && Date.parse(e.start) > t);
  if (nowIndex === -1) nowIndex = entries.length;
  // Ce qui commence dans l'heure d'abord (c'est ce qu'il ne faut pas rater), sinon ce qui est en cours :
  // une ligne reste surlignée tant qu'on y est.
  const open = (e: FeedEntry) => e.start !== null && !e.done && !e.cancelled;
  const current = entries.find((e) => open(e) && Date.parse(e.start!) <= t && e.end !== null && Date.parse(e.end) > t);
  const next = entries.find((e) => open(e) && Date.parse(e.start!) > t && Date.parse(e.start!) - t <= IMMINENT_MINUTES * 60_000);
  return { nowIndex, imminent: (next ?? current)?.key ?? null, past };
}

/** Les rendez-vous qui se chevauchent (annulés exclus) : chacun reçoit le badge « En même temps ». */
export function simultaneous(entries: readonly FeedEntry[]): Set<string> {
  const timed = entries.filter((e) => e.kind === "event" && !e.cancelled && e.start && e.end);
  const out = new Set<string>();
  for (const a of timed) {
    for (const b of timed) {
      if (a.key === b.key) continue;
      if (Date.parse(a.start!) < Date.parse(b.end!) && Date.parse(b.start!) < Date.parse(a.end!)) out.add(a.key);
    }
  }
  return out;
}

/** Une adresse de visio dans le lieu d'un rendez-vous : seulement un lien https, jamais deviné dans le texte. */
export function meetingUrl(location: string | null | undefined): string | null {
  const value = location?.trim();
  if (!value || !/^https:\/\/\S+$/.test(value)) return null;
  try {
    return new URL(value).href;
  } catch {
    return null;
  }
}

/** Les lignes dans l'ordre : la journée (sans heure) d'abord, puis l'heure, puis le titre. */
export function sortFeed<T extends Pick<FeedEntry, "start" | "title">>(entries: T[]): T[] {
  return [...entries].sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "") || a.title.localeCompare(b.title, "fr"));
}
