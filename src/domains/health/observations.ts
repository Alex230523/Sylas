import { randomUUID } from "node:crypto";
import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isLocalDate, isLocalTime, localDate, zonedTimeToInstant } from "../../lib/time";
import {
  MANUAL_KINDS,
  isLimbKind,
  isObservationKind,
  isValidValue,
  LIMB_MASS_MIN_KG,
  MEASURES,
  SEGMENTS,
  type MeasureNature,
  type ObservationKind,
  type ObservationValue,
  type Segment,
} from "./catalog";
import { saveDailyMetrics } from "./metrics";
import { isAuthoritative, readAuthority, type Authority } from "./authority";
import { HEALTH_CONTEXT, open, seal } from "./secure";

/**
 * Observations horodatées (ADR 0058) : chaque mesure à son heure, avec sa
 * provenance. La valeur, l'unité, la nature et la provenance détaillée sont
 * CHIFFRÉES ensemble ; la sorte, l'heure, la source d'entrée et le membre sont
 * en clair (comme la sorte et le jour de `health_metrics`).
 *
 * Qui lit en clair : la zone santé (connexion récente). Les fonctions sans
 * trousseau ne rendent que des sortes, des jours et des nombres.
 */
export type ObservationSource = "apple_health" | "garmin" | "file" | "manual";

export type ObservationInput = {
  kind: ObservationKind;
  measuredAt: Date;
  /** Décalage lu dans la date reçue ; `null` si la source ne le dit pas (jamais inventé). */
  utcOffsetMinutes: number | null;
  /** Valeur déjà convertie dans l'unité du catalogue. */
  value: ObservationValue;
  segment?: Segment;
  /** Application ou appareil tel que la source le nomme ; `null` : provenance inconnue, qui le reste. */
  origin: string | null;
};

export type Observation = {
  id: string;
  kind: ObservationKind;
  measuredAt: Date;
  day: string;
  source: ObservationSource;
  segment: Segment;
  sessionId: string | null;
  value: ObservationValue;
  unit: string;
  nature: MeasureNature;
  origin: string | null;
};

type Stored = { v: ObservationValue; unit: string; nature: MeasureNature; origin: string | null };

export type SaveReport = { created: number; updated: number; unchanged: number; refused: number; kinds: ObservationKind[] };

/** Version du lecteur qui a écrit la ligne : un changement de règle d'import se repère sans relire les valeurs. */
export const IMPORT_VERSION = 1;

const sameValue = (a: ObservationValue, b: ObservationValue) => JSON.stringify(a) === JSON.stringify(b);

/** Les sortes pesées ensemble sur une balance : une même prise quand elles ont le même instant. */
const inSession = (kind: ObservationKind) => MEASURES[kind].family !== "cardio";

/**
 * Enregistre des observations sans jamais doubler : le même échantillon (sorte,
 * instant, source, membre) renvoyé ne crée rien ; une valeur différente pour le
 * même échantillon est une correction de la source ; une observation retirée
 * par Alex ne revient pas (`refused`). Deux pesées du même jour à deux heures
 * différentes restent deux observations.
 */
export async function saveObservations(
  db: Queryable,
  keyring: Keyring,
  observations: readonly ObservationInput[],
  source: ObservationSource,
): Promise<SaveReport> {
  const report: SaveReport = { created: 0, updated: 0, unchanged: 0, refused: 0, kinds: [] };
  if (!observations.length) return report;
  return withTransaction(db, async (client) => {
    const sessions = new Map<number, string>();
    const touched = new Set<ObservationKind>();
    const weightDays = new Set<string>();
    for (const o of observations) {
      const segment = o.segment ?? "";
      if (!isValidValue(o.kind, o.value, o.segment ?? "") || Number.isNaN(o.measuredAt.getTime())) {
        report.refused++;
        continue;
      }
      const day = localDate(o.measuredAt);
      // Même refusée ou inchangée : la valeur du jour vient d'être réécrite par l'envoi, elle doit resuivre les pesées gardées.
      if (o.kind === "weight" && segment === "") weightDays.add(day);
      const data: Stored = {
        v: o.value,
        unit: MEASURES[o.kind].unit,
        nature: MEASURES[o.kind].nature,
        origin: o.origin?.slice(0, 120) || null,
      };
      const existing = (
        await client.query<{ id: string; data_encrypted: string; removed_at: Date | null }>(
          `SELECT id, data_encrypted, removed_at FROM health_observations
            WHERE kind = $1 AND measured_at = $2 AND source = $3 AND segment = $4 FOR UPDATE`,
          [o.kind, o.measuredAt, source, segment],
        )
      ).rows[0];
      if (existing?.removed_at) {
        report.refused++;
        continue;
      }
      if (existing) {
        const before = JSON.parse(open(keyring, existing.data_encrypted, HEALTH_CONTEXT.observation(existing.id))!) as Stored;
        if (sameValue(before.v, data.v) && before.origin === data.origin) {
          report.unchanged++;
          continue;
        }
        await client.query(`UPDATE health_observations SET data_encrypted = $2, received_at = now(), import_version = $3 WHERE id = $1`, [
          existing.id,
          seal(keyring, JSON.stringify(data), HEALTH_CONTEXT.observation(existing.id)),
          IMPORT_VERSION,
        ]);
        report.updated++;
      } else {
        let sessionId: string | null = null;
        if (inSession(o.kind)) {
          const at = o.measuredAt.getTime();
          sessionId =
            sessions.get(at) ??
            (
              await client.query<{ session_id: string }>(
                `SELECT session_id FROM health_observations WHERE measured_at = $1 AND source = $2 AND session_id IS NOT NULL LIMIT 1`,
                [o.measuredAt, source],
              )
            ).rows[0]?.session_id ??
            randomUUID();
          sessions.set(at, sessionId);
        }
        const id = randomUUID();
        await client.query(
          `INSERT INTO health_observations (id, kind, measured_at, day, utc_offset_minutes, source, segment, session_id, data_encrypted, import_version)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            id,
            o.kind,
            o.measuredAt,
            day,
            o.utcOffsetMinutes,
            source,
            segment,
            sessionId,
            seal(keyring, JSON.stringify(data), HEALTH_CONTEXT.observation(id)),
            IMPORT_VERSION,
          ],
        );
        report.created++;
      }
      touched.add(o.kind);
    }
    for (const day of weightDays) await projectWeightDay(client, keyring, day);
    report.kinds = [...touched].sort();
    return report;
  });
}

/**
 * Le poids du jour de `health_metrics` (tuiles, habitudes, progrès) suit les
 * pesées gardées : la dernière du jour, prise parmi celles de la balance qui
 * fait foi quand il y en a une ce jour-là (ADR 0065). Si Alex a retiré toutes
 * les pesées d'un jour, la valeur du jour disparaît aussi. Un jour d'avant ce
 * socle (sans aucune observation) n'est pas touché.
 */
async function projectWeightDay(db: Queryable, keyring: Keyring, day: string, authority?: Authority): Promise<void> {
  const rows = (
    await db.query<{ id: string; source: ObservationSource; data_encrypted: string; removed_at: Date | null }>(
      `SELECT id, source, data_encrypted, removed_at FROM health_observations
        WHERE kind = 'weight' AND day = $1 AND segment = '' ORDER BY measured_at DESC, received_at DESC`,
      [day],
    )
  ).rows;
  if (!rows.length) return;
  const kept = rows
    .filter((r) => !r.removed_at)
    .map((r) => ({ source: r.source, data: JSON.parse(open(keyring, r.data_encrypted, HEALTH_CONTEXT.observation(r.id))!) as Stored }));
  if (!kept.length) {
    await db.query(`DELETE FROM health_metrics WHERE kind = 'weight' AND day = $1`, [day]);
    return;
  }
  const rule = authority ?? (await readAuthority(db, keyring));
  const last = kept.find((k) => isAuthoritative({ kind: "weight", source: k.source, origin: k.data.origin }, rule)) ?? kept[0]!;
  await saveDailyMetrics(db, keyring, [{ kind: "weight", day, value: last.data.v as number }]);
}

/**
 * Recalcule le poids du jour de tous les jours qui portent une pesée : à
 * appeler quand la balance qui fait foi change (fiche enregistrée ou retirée).
 * Retourne le nombre de jours revus.
 */
export async function reprojectWeightDays(db: Queryable, keyring: Keyring): Promise<number> {
  return withTransaction(db, async (client) => {
    const days = (
      await client.query<{ day: string }>(
        `SELECT DISTINCT day::text AS day FROM health_observations WHERE kind = 'weight' AND segment = '' ORDER BY 1`,
      )
    ).rows;
    const authority = await readAuthority(client, keyring);
    for (const { day } of days) await projectWeightDay(client, keyring, day, authority);
    return days.length;
  });
}

export type ObservationQuery = {
  kinds?: readonly ObservationKind[];
  from: string;
  to: string;
  /** Les N plus récentes seulement. Sans limite, TOUT est lu : une lecture ne s'arrête jamais en silence. */
  limit?: number;
  /** Taille d'une page de lecture (réglable pour les tests). */
  pageSize?: number;
};

type ObservationRow = {
  id: string;
  kind: string;
  measured_at: Date;
  day: string;
  source: ObservationSource;
  segment: Segment;
  session_id: string | null;
  data_encrypted: string;
  /** L'heure telle que la base la garde (à la microseconde), pour reprendre la lecture exactement après cette ligne. */
  cursor: string;
};

const READ_PAGE = 5000;

/**
 * Observations gardées (non retirées) entre deux jours inclus, de la plus
 * récente à la plus ancienne. Lues page par page jusqu'au bout : un effacement
 * par provenance, une recherche de doublons ou une comparaison de périodes qui
 * s'arrêterait à un plafond donnerait un résultat faux sans le dire.
 */
export async function readObservations(db: Queryable, keyring: Keyring, query: ObservationQuery): Promise<Observation[]> {
  const pageSize = Math.min(Math.max(query.pageSize ?? READ_PAGE, 1), READ_PAGE);
  const wanted = query.limit === undefined ? Infinity : Math.max(query.limit, 1);
  const kinds = query.kinds?.length ? [...query.kinds] : null;
  const rows: ObservationRow[] = [];
  let after: ObservationRow | null = null;
  while (rows.length < wanted) {
    const take = Math.min(pageSize, wanted - rows.length);
    // Page suivante : strictement après la dernière ligne lue, dans l'ordre du tri (heure décroissante, puis sorte, puis identifiant).
    const page: ObservationRow[] = (
      await db.query<ObservationRow>(
        `SELECT id, kind, measured_at, day::text AS day, source, segment, session_id, data_encrypted, measured_at::text AS cursor
           FROM health_observations
          WHERE removed_at IS NULL AND day BETWEEN $1 AND $2 AND ($3::text[] IS NULL OR kind = ANY($3))
            AND ($5::timestamptz IS NULL OR measured_at < $5 OR (measured_at = $5 AND (kind, id::text) > ($6, $7)))
          ORDER BY measured_at DESC, kind, id::text LIMIT $4`,
        [query.from, query.to, kinds, take, after?.cursor ?? null, after?.kind ?? null, after?.id ?? null],
      )
    ).rows;
    rows.push(...page);
    if (page.length < take) break;
    after = page.at(-1)!;
  }
  const result: Observation[] = [];
  for (const r of rows) {
    // Une sorte écrite par une version plus récente et inconnue d'ici : on ne l'invente pas.
    if (!isObservationKind(r.kind)) continue;
    const data = JSON.parse(open(keyring, r.data_encrypted, HEALTH_CONTEXT.observation(r.id))!) as Stored;
    result.push({
      id: r.id,
      kind: r.kind,
      measuredAt: r.measured_at,
      day: r.day,
      source: r.source,
      segment: r.segment,
      sessionId: r.session_id,
      value: data.v,
      unit: data.unit,
      nature: data.nature,
      origin: data.origin,
    });
  }
  return result;
}

/** Ce qui est reçu, SANS valeur (réglages, écrans hors de la zone santé) : sorte, source, dernier jour, nombre. */
export async function observationCoverage(
  db: Queryable,
): Promise<{ kind: string; source: ObservationSource; lastDay: string; count: number }[]> {
  return (
    await db.query<{ kind: string; source: ObservationSource; last_day: string; count: number }>(
      `SELECT kind, source, max(day)::text AS last_day, count(*)::int AS count
         FROM health_observations WHERE removed_at IS NULL GROUP BY kind, source ORDER BY kind, source`,
    )
  ).rows.map((r) => ({ kind: r.kind, source: r.source, lastDay: r.last_day, count: r.count }));
}

type Meta = { ipAddress?: string | null; userAgent?: string | null };

/**
 * Retire une observation : sa valeur est effacée (le chiffré est remplacé), la
 * ligne reste comme repère pour qu'un renvoi de la source ne la ramène pas.
 */
export async function removeObservation(db: Queryable, keyring: Keyring, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const row = (
      await client.query<{ kind: string; day: string; segment: string }>(
        `SELECT kind, day::text AS day, segment FROM health_observations WHERE id = $1 AND removed_at IS NULL FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND");
    await client.query(`UPDATE health_observations SET removed_at = now(), data_encrypted = $2 WHERE id = $1`, [
      id,
      seal(keyring, JSON.stringify({ removed: true }), HEALTH_CONTEXT.observation(id)),
    ]);
    if (row.kind === "weight" && row.segment === "") await projectWeightDay(client, keyring, row.day);
    await emitEvent(client, { type: "health.record_changed", actor, payload: { part: "observation", action: "deleted" } });
    await audit(client, { actor, action: "health.record_deleted", target: id, details: { kind: "observation" }, ...meta });
  });
}

/** Saisie à la main : une sorte, le jour et l'heure lus sur l'appareil, la valeur dans l'unité de SYLAS. */
export const manualObservationSchema = z
  .object({
    kind: z.enum(MANUAL_KINDS),
    day: z.string().refine(isLocalDate, "jour attendu : AAAA-MM-JJ"),
    time: z.string().refine(isLocalTime, "heure attendue : HH:MM"),
    value: z.number().finite().optional(),
    systolic: z.number().finite().optional(),
    diastolic: z.number().finite().optional(),
    /** Le membre mesuré (bras, jambe, tronc) ; vide : le corps entier. */
    segment: z.enum(SEGMENTS as [Segment, ...Segment[]]).default(""),
  })
  .refine((o) => o.segment === "" || isLimbKind(o.kind), { message: "cette mesure n'existe pas par membre" })
  .refine((o) => (o.kind === "blood_pressure" ? o.systolic !== undefined && o.diastolic !== undefined : o.value !== undefined), {
    message: "valeur manquante (une tension demande ses deux chiffres)",
  });

/**
 * Ajoute une observation saisie par Alex (source « manual », provenance : aucune,
 * il n'y a pas d'appareil à nommer). Même contrôle de bornes que pour un envoi ;
 * une heure à venir est refusée ; deux saisies de la même sorte à la même minute
 * sont la même observation.
 */
export async function addManualObservation(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof manualObservationSchema>,
  actor: Actor,
): Promise<void> {
  const data = manualObservationSchema.parse(input);
  const measuredAt = zonedTimeToInstant(data.day, data.time.slice(0, 5));
  if (measuredAt.getTime() > Date.now() + 60_000) throw new AppError("INVALID_INPUT", "cette heure n'est pas encore passée");
  const value: ObservationValue =
    data.kind === "blood_pressure"
      ? { systolic: Math.round(data.systolic!), diastolic: Math.round(data.diastolic!) }
      : Math.round(data.value! * 100) / 100;
  if (!isValidValue(data.kind, value, data.segment)) {
    const d = MEASURES[data.kind];
    const min = data.segment !== "" && d.unit === "kg" ? LIMB_MASS_MIN_KG : d.min;
    throw new AppError(
      "INVALID_INPUT",
      data.kind === "blood_pressure"
        ? `tension attendue en ${d.unit}, le premier chiffre plus grand que le second`
        : `valeur attendue entre ${min} et ${d.max} ${d.unit} : vérifie l'unité`,
    );
  }
  await withTransaction(db, async (client) => {
    const report = await saveObservations(
      client,
      keyring,
      [{ kind: data.kind, segment: data.segment, measuredAt, utcOffsetMinutes: null, value, origin: null }],
      "manual",
    );
    if (report.refused) throw new AppError("CONFLICT", "une saisie retirée existe déjà à cette heure : change l'heure d'une minute");
    if (report.unchanged) throw new AppError("CONFLICT", "cette saisie existe déjà");
    await emitEvent(client, {
      type: "health.record_changed",
      actor,
      payload: { part: "observation", action: report.created ? "created" : "updated" },
    });
  });
}
