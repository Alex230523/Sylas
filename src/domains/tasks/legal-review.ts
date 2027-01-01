import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { emitEvent } from "../../lib/events/events";
import { notificationExists, notify } from "../../lib/notifications/notifications";

/**
 * Veille légale de janvier (ADR 0084). Le contrôle se fait hors de SYLAS : un agent (Claude, un autre) relit
 * les sources officielles des repères du registre `docs/VEILLE-LEGALE.md`. Ici, SYLAS garde seulement la trace
 * de chaque passage, prévient Alex du résultat, et rappelle fin janvier qu'aucun passage n'a eu lieu : le filet
 * ne dépend pas de l'agent branché. SYLAS ne fait lui-même aucune requête externe.
 */
export const LEGAL_REVIEW_SOURCE = "veille-legale";

const count = z.coerce.number().int().min(0).max(100);

export const legalReviewSchema = z.object({
  /** L'année dont les repères ont été contrôlés. */
  year: z.coerce.number().int().min(2020).max(2100),
  /** Modifications proposées à Alex (« À valider », ou à faire par une pull request). */
  proposals: count.default(0),
  /** Repères dont la valeur de l'année n'est pas encore publiée. */
  pending: count.default(0),
  /** Repères que le passage n'a pas pu vérifier. */
  unverified: count.default(0),
  /** Noté par Alex lui-même, depuis l'écran : pas de notification, il vient de cliquer. */
  byHand: z.boolean().default(false),
});

export type LegalReview = { year: number; reviewedOn: string; proposals: number; pending: number; unverified: number };

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Le titre de la notification : ce qu'Alex doit savoir sans l'ouvrir. */
export function legalReviewTitle(review: Pick<LegalReview, "year" | "proposals" | "pending">): string {
  if (review.proposals > 0)
    return `Veille légale ${review.year} : ${plural(review.proposals, "modification proposée", "modifications proposées")}`;
  if (review.pending > 0)
    return `Veille légale ${review.year} : rien à changer pour l'instant, ${plural(review.pending, "repère pas encore publié", "repères pas encore publiés")}`;
  return `Veille légale ${review.year} : rien ne change`;
}

/**
 * Note un passage du contrôle et prévient Alex, même quand rien ne change (c'est sa demande). Les détails
 * (valeurs, sources) ne sont pas ici : ils sont dans le compte rendu de l'agent et dans « À valider ».
 */
export async function recordLegalReview(
  db: Queryable,
  input: z.input<typeof legalReviewSchema>,
  actor: Actor,
  today: string,
): Promise<LegalReview> {
  const data = legalReviewSchema.parse(input);
  return withTransaction(db, async (client) => {
    await client.query(`INSERT INTO legal_reviews (year, reviewed_on, proposals, pending, unverified) VALUES ($1, $2, $3, $4, $5)`, [
      data.year,
      today,
      data.proposals,
      data.pending,
      data.unverified,
    ]);
    await emitEvent(client, {
      type: "task.legal_review_recorded",
      actor,
      payload: { year: data.year, proposals: data.proposals, pending: data.pending },
    });
    const details = [
      data.proposals > 0 ? "Les propositions t'attendent dans « À valider »." : null,
      data.pending > 0 ? "Ce qui n'est pas encore publié sera revu au prochain passage." : null,
      data.unverified > 0 ? `${plural(data.unverified, "repère n'a pas pu être vérifié", "repères n'ont pas pu être vérifiés")}.` : null,
      "Le détail est dans la tâche « Veille légale » du jour.",
    ].filter(Boolean);
    if (data.byHand)
      return { year: data.year, reviewedOn: today, proposals: data.proposals, pending: data.pending, unverified: data.unverified };
    await notify(client, {
      level: data.proposals > 0 ? "warning" : "info",
      title: legalReviewTitle(data),
      body: details.join(" "),
      href: data.proposals > 0 ? "/assistant#propositions" : "/taches",
      source: LEGAL_REVIEW_SOURCE,
      dedupeKey: `veille-legale-${data.year}-${today}`,
      push: true,
    });
    return { year: data.year, reviewedOn: today, proposals: data.proposals, pending: data.pending, unverified: data.unverified };
  });
}

/** Le dernier passage pour une année, s'il y en a eu un. */
export async function lastLegalReview(db: Queryable, year: number): Promise<LegalReview | null> {
  const row = (
    await db.query<{ year: number; reviewed_on: string; proposals: number; pending: number; unverified: number }>(
      `SELECT year, reviewed_on::text AS reviewed_on, proposals, pending, unverified FROM legal_reviews
        WHERE year = $1 ORDER BY reviewed_on DESC, created_at DESC LIMIT 1`,
      [year],
    )
  ).rows[0];
  return row
    ? { year: row.year, reviewedOn: row.reviewed_on, proposals: row.proposals, pending: row.pending, unverified: row.unverified }
    : null;
}

/**
 * Le rappel à envoyer aujourd'hui, ou null. Deux rappels au plus par an : à partir du 27 janvier, puis à partir
 * du 10 février ; plus rien après mars (le contrôle de janvier n'a plus de sens, celui de l'an prochain viendra).
 * Fonction pure.
 */
export function missingReviewStep(today: string): "janvier" | "fevrier" | null {
  const monthDay = today.slice(5);
  if (monthDay >= "01-27" && monthDay < "02-10") return "janvier";
  if (monthDay >= "02-10" && monthDay <= "03-31") return "fevrier";
  return null;
}

/** Fin janvier sans aucun passage pour l'année : SYLAS le dit, une fois par étape. */
export async function remindMissingLegalReview(
  db: Queryable,
  today: string,
  dryRun = false,
): Promise<{ notified: boolean; reason: "hors-periode" | "fait" | "deja-rappele" | "rappel" }> {
  const step = missingReviewStep(today);
  if (!step) return { notified: false, reason: "hors-periode" };
  const year = Number(today.slice(0, 4));
  if (await lastLegalReview(db, year)) return { notified: false, reason: "fait" };
  const dedupeKey = `veille-legale-manquante-${year}-${step}`;
  if (await notificationExists(db, dedupeKey)) return { notified: false, reason: "deja-rappele" };
  if (dryRun) return { notified: true, reason: "rappel" };
  await notify(db, {
    level: "warning",
    title: `Veille légale ${year} : le contrôle de janvier n'a pas eu lieu`,
    body: "Aucun passage n'est noté cette année : les plafonds et repères légaux de SYLAS n'ont pas été relus. Relance la tâche planifiée de ton agent, ou fais le contrôle à la main avec le registre docs/VEILLE-LEGALE.md, puis note-le dans Automatisations.",
    href: "/automatisations#veille-legale-manquante",
    source: LEGAL_REVIEW_SOURCE,
    dedupeKey,
  });
  return { notified: true, reason: "rappel" };
}
