import type { Queryable } from "./db";

/**
 * Le temps d'une séance de concentration (plan unique 24) se lit toujours depuis une échéance
 * absolue : `endsAt` quand le minuteur tourne, `remainingSeconds` figé quand il est en pause. Un
 * onglet en arrière-plan, un ordinateur mis en veille ou une page rechargée retombent donc sur la
 * bonne valeur, là où un compteur qui décrémente chaque seconde prenait du retard.
 */
export type FocusClock = {
  /** Échéance absolue (ISO) quand le minuteur tourne ; null en pause. */
  endsAt: string | null;
  /** Secondes restantes au moment de la pause ; ignoré quand le minuteur tourne. */
  remainingSeconds: number;
  /** Durée totale prévue, prolongations comprises. */
  plannedSeconds: number;
};

/** Secondes restantes à l'instant `now` (jamais négatif : à zéro, le minuteur attend Alex). */
export function remainingAt(clock: FocusClock, now: number): number {
  if (!clock.endsAt) return Math.max(0, clock.remainingSeconds);
  return Math.max(0, Math.ceil((Date.parse(clock.endsAt) - now) / 1000));
}

/** « 24:12 », « 105:00 » : minutes et secondes, sans heures (une séance dure au plus six heures). */
export function formatClock(seconds: number): string {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Après la fin prévue, une séance oubliée retient encore les notifications un quart d'heure, pas plus. */
export const HOLD_AFTER_END_MINUTES = 15;
/** Une pause retient les notifications une demi-heure au plus. */
export const HOLD_DURING_PAUSE_MINUTES = 30;

/**
 * Une séance ouverte retient-elle les notifications poussées ? Oui si elle tourne (jusqu'à un quart
 * d'heure après sa fin prévue) ou si sa pause date de moins d'une demi-heure. Une séance oubliée la
 * veille ne bloque rien : ce qui n'est pas dit au téléphone doit l'être vraiment.
 */
export async function pushesHeld(db: Queryable): Promise<boolean> {
  const result = await db.query<{ held: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM focus_sessions
        WHERE ended_at IS NULL
          AND ((ends_at IS NOT NULL AND ends_at > now() - make_interval(mins => $1))
            OR (paused_at IS NOT NULL AND paused_at > now() - make_interval(mins => $2)))
     ) AS held`,
    [HOLD_AFTER_END_MINUTES, HOLD_DURING_PAUSE_MINUTES],
  );
  return result.rows[0]?.held ?? false;
}
