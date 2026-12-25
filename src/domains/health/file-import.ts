import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate } from "../../lib/time";
import { importMappingSchema, MAX_IMPORT_CHARS, parseCsv, planImport, type IgnoredReason } from "./file-import-format";
import { readObservations, saveObservations } from "./observations";

/**
 * Import d'un fichier de mesures (lot B) : vérification à blanc, puis écriture
 * seulement quand Alex le confirme. Le fichier n'est gardé nulle part : il est
 * lu, ses observations sont chiffrées comme les autres (source « file »), et
 * le texte reçu est oublié.
 */
export const fileImportSchema = z.object({
  text: z.string().min(1).max(MAX_IMPORT_CHARS),
  mapping: importMappingSchema,
  /** `false` : vérifier sans rien écrire. `true` : écrire. */
  apply: z.boolean(),
});

export type FileImportReport = {
  applied: boolean;
  rows: number;
  /** Observations lisibles dans le fichier. */
  readable: number;
  /** Nouvelles (ou qui le seraient), déjà importées à l'identique, corrigées, retirées par Alex et non reprises. */
  created: number;
  unchanged: number;
  updated: number;
  refused: number;
  /** Déjà reçues d'une autre source à la même minute : non importées, pour ne pas doubler. */
  duplicates: number;
  empty: number;
  ignored: Record<IgnoredReason, number>;
};

const minute = (at: Date) => Math.floor(at.getTime() / 60_000);

/**
 * Vérifie ou applique un import. Les deux passent par le même calcul : la
 * vérification écrit puis REVIENT à un point de reprise, si bien que ce
 * qu'elle annonce est exactement ce que l'import ferait.
 */
export async function runFileImport(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof fileImportSchema>,
  actor: Actor,
): Promise<FileImportReport> {
  const data = fileImportSchema.parse(input);
  let table;
  try {
    table = parseCsv(data.text);
  } catch (error) {
    throw new AppError("INVALID_INPUT", error instanceof RangeError ? error.message : "fichier illisible");
  }
  const used = [data.mapping.dateColumn, data.mapping.timeColumn, ...data.mapping.columns.map((c) => c.index)];
  if (data.mapping.pressure) used.push(data.mapping.pressure.systolic, data.mapping.pressure.diastolic);
  if (used.some((i) => i !== null && i >= table.headers.length))
    throw new AppError("INVALID_INPUT", "une colonne choisie n'existe pas dans ce fichier");
  const plan = planImport(table, data.mapping);
  const report: FileImportReport = {
    applied: data.apply,
    rows: plan.rows,
    readable: plan.observations.length,
    created: 0,
    unchanged: 0,
    updated: 0,
    refused: 0,
    duplicates: 0,
    empty: plan.empty,
    ignored: plan.ignored,
  };
  if (!plan.observations.length) return report;

  await withTransaction(db, async (client) => {
    // La vérification écrit puis revient à ce point de reprise. Un point de reprise, et non une erreur levée :
    // appelée par la couche d'actions, cette fonction est déjà dans la transaction de l'appelant, qui, elle, est validée.
    await client.query(`SAVEPOINT health_file_import`);
    // Une mesure déjà reçue d'une autre source (Apple Santé, saisie) à la même minute n'est pas importée une seconde fois.
    const days = plan.observations.map((o) => localDate(o.measuredAt)).sort();
    const existing = await readObservations(client, keyring, { from: days[0]!, to: days.at(-1)! });
    const elsewhere = new Set(existing.filter((o) => o.source !== "file").map((o) => `${o.kind}|${o.segment}|${minute(o.measuredAt)}`));
    const fresh = plan.observations.filter((o) => !elsewhere.has(`${o.kind}|${o.segment}|${minute(o.measuredAt)}`));
    report.duplicates = plan.observations.length - fresh.length;
    const saved = await saveObservations(
      client,
      keyring,
      fresh.map((o) => ({
        kind: o.kind,
        segment: o.segment,
        measuredAt: o.measuredAt,
        utcOffsetMinutes: null,
        value: o.value,
        origin: data.mapping.origin,
      })),
      "file",
    );
    Object.assign(report, { created: saved.created, unchanged: saved.unchanged, updated: saved.updated, refused: saved.refused });
    if (!data.apply) {
      await client.query(`ROLLBACK TO SAVEPOINT health_file_import`);
      return;
    }
    await client.query(`RELEASE SAVEPOINT health_file_import`);
    if (saved.created + saved.updated) {
      await emitEvent(client, {
        type: "health.observations_received",
        actor,
        payload: { count: saved.created + saved.updated, kinds: saved.kinds },
      });
    }
    await audit(client, {
      actor,
      action: "health.file_imported",
      target: "sante",
      details: { rows: plan.rows, created: saved.created, updated: saved.updated },
    });
  });
  return report;
}
