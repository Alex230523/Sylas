import { gunzipSync, gzipSync } from "node:zlib";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem } from "../../lib/items/items";
import { linkItems } from "../../lib/items/links";
import { isLocalDate } from "../../lib/time";
import { GENERIC_TITLES } from "./format";
import { GENOME_PROVIDERS, isRsid, lookupGenotype, normalizeRsid, parseRawGenome, type GenomeProvider } from "./genome-format";
import type { LabValue } from "./lab-format";
import { HEALTH_CONTEXT, open, seal } from "./secure";

/**
 * Dossier de santé, deuxième partie (décembre 2026) : la fiche de base, les
 * prises de sang et le génome. Même règle que le reste du module (ADR 0024) :
 * tout ce qui dit quelque chose est chiffré, avec un contexte propre à sa
 * place ; les événements ne disent que ce qui a changé, jamais quoi.
 */
type Meta = { ipAddress?: string | null; userAgent?: string | null };

const dateSchema = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

// ── Fiche de base ──────────────────────────────────────────────────────────

export const BLOOD_TYPES = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

export const profileSchema = z.object({
  bloodType: z
    .enum(BLOOD_TYPES)
    .nullish()
    .transform((v) => v ?? null),
  allergies: text(1000),
  emergencyContacts: text(1000),
  doctorId: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
  insurer: text(200),
  organDonor: z.enum(["yes", "no", "unknown"]).default("unknown"),
  heightCm: z
    .number()
    .int()
    .min(50)
    .max(250)
    .nullish()
    .transform((v) => v ?? null),
  // Le poids qu'Alex vise : affiché à côté du poids mesuré (Aujourd'hui, style Givre). Donnée de santé, chiffrée avec la fiche.
  idealWeightKg: z
    .number()
    .min(20)
    .max(300)
    .nullish()
    .transform((v) => v ?? null),
  notes: text(2000),
});
export type HealthProfile = z.output<typeof profileSchema>;

const EMPTY_PROFILE: HealthProfile = {
  bloodType: null,
  allergies: null,
  emergencyContacts: null,
  doctorId: null,
  insurer: null,
  organDonor: "unknown",
  heightCm: null,
  idealWeightKg: null,
  notes: null,
};

export async function getHealthProfile(db: Queryable, keyring: Keyring): Promise<HealthProfile> {
  const row = (await db.query<{ data_enc: string }>(`SELECT data_enc FROM health_profile WHERE id`)).rows[0];
  if (!row) return { ...EMPTY_PROFILE };
  return { ...EMPTY_PROFILE, ...profileSchema.parse(JSON.parse(open(keyring, row.data_enc, HEALTH_CONTEXT.profile)!)) };
}

export async function saveHealthProfile(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof profileSchema>,
  actor: Actor,
): Promise<void> {
  const data = profileSchema.parse(input);
  await withTransaction(db, async (client) => {
    if (data.doctorId) {
      const found = await client.query(`SELECT 1 FROM health_practitioners WHERE person_item_id = $1`, [data.doctorId]);
      if (!found.rowCount) throw new AppError("INVALID_INPUT", "le médecin traitant est à choisir parmi les soignants");
    }
    await client.query(
      `INSERT INTO health_profile (id, data_enc) VALUES (true, $1)
       ON CONFLICT (id) DO UPDATE SET data_enc = EXCLUDED.data_enc, updated_at = now()`,
      [seal(keyring, JSON.stringify(data), HEALTH_CONTEXT.profile)],
    );
    await emitEvent(client, { type: "health.record_changed", actor, payload: { part: "profile", action: "updated" } });
  });
}

// ── Prises de sang ─────────────────────────────────────────────────────────

const labValueSchema = z
  .object({
    analyte: z.string().trim().min(1).max(120),
    value: z.number().finite(),
    unit: text(30),
    low: z
      .number()
      .finite()
      .nullish()
      .transform((v) => v ?? null),
    high: z
      .number()
      .finite()
      .nullish()
      .transform((v) => v ?? null),
  })
  .refine((v) => v.low === null || v.high === null || v.low <= v.high, "la borne basse dépasse la borne haute");

export const labReportSchema = z.object({
  takenOn: dateSchema,
  practitionerId: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
  lab: text(200),
  notes: text(5000),
  values: z.array(labValueSchema).min(1, "au moins une valeur").max(200),
});

export type LabReport = {
  id: string;
  takenOn: string;
  practitionerId: string | null;
  practitionerName: string | null;
  lab: string | null;
  notes: string | null;
  values: LabValue[];
};

export async function listLabReports(db: Queryable, keyring: Keyring): Promise<LabReport[]> {
  const reports = (
    await db.query<{
      item_id: string;
      taken_on: string;
      practitioner_item_id: string | null;
      practitioner_name: string | null;
      lab_enc: string | null;
      notes_enc: string | null;
    }>(
      `SELECT r.item_id, r.taken_on::text, r.practitioner_item_id, p.title AS practitioner_name, r.lab_enc, r.notes_enc
         FROM health_lab_reports r JOIN items i ON i.id = r.item_id
         LEFT JOIN items p ON p.id = r.practitioner_item_id
        WHERE i.archived_at IS NULL
        ORDER BY r.taken_on DESC, r.created_at DESC`,
    )
  ).rows;
  if (!reports.length) return [];
  const results = (
    await db.query<{ id: string; report_item_id: string; data_enc: string }>(
      `SELECT id, report_item_id, data_enc FROM health_lab_results WHERE report_item_id = ANY($1::uuid[]) ORDER BY position`,
      [reports.map((r) => r.item_id)],
    )
  ).rows;
  const byReport = new Map<string, LabValue[]>();
  for (const r of results) {
    const list = byReport.get(r.report_item_id) ?? [];
    list.push(JSON.parse(open(keyring, r.data_enc, HEALTH_CONTEXT.labResult(r.id))!) as LabValue);
    byReport.set(r.report_item_id, list);
  }
  return reports.map((r) => ({
    id: r.item_id,
    takenOn: r.taken_on,
    practitionerId: r.practitioner_item_id,
    practitionerName: r.practitioner_name,
    lab: open(keyring, r.lab_enc, HEALTH_CONTEXT.labReportLab(r.item_id)),
    notes: open(keyring, r.notes_enc, HEALTH_CONTEXT.labReportNotes(r.item_id)),
    values: byReport.get(r.item_id) ?? [],
  }));
}

export async function createLabReport(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof labReportSchema>,
  actor: Actor,
): Promise<string> {
  const data = labReportSchema.parse(input);
  return withTransaction(db, async (client) => {
    if (data.practitionerId) {
      const found = await client.query(`SELECT 1 FROM health_practitioners WHERE person_item_id = $1`, [data.practitionerId]);
      if (!found.rowCount) throw new AppError("INVALID_INPUT", "le soignant est à choisir parmi les soignants");
    }
    const item = await createItem(
      client,
      {
        kind: "health_record",
        title: GENERIC_TITLES.labReport,
        contextId: "sante",
        occurredAt: new Date(`${data.takenOn}T12:00:00Z`),
      },
      actor,
    );
    await client.query(
      `INSERT INTO health_lab_reports (item_id, taken_on, practitioner_item_id, lab_enc, notes_enc) VALUES ($1, $2, $3, $4, $5)`,
      [
        item.id,
        data.takenOn,
        data.practitionerId,
        seal(keyring, data.lab, HEALTH_CONTEXT.labReportLab(item.id)),
        seal(keyring, data.notes, HEALTH_CONTEXT.labReportNotes(item.id)),
      ],
    );
    for (const [position, value] of data.values.entries()) {
      const id = crypto.randomUUID();
      await client.query(`INSERT INTO health_lab_results (id, report_item_id, position, data_enc) VALUES ($1, $2, $3, $4)`, [
        id,
        item.id,
        position,
        seal(keyring, JSON.stringify(value), HEALTH_CONTEXT.labResult(id)),
      ]);
    }
    if (data.practitionerId) await linkItems(client, { fromItemId: item.id, toItemId: data.practitionerId, relation: "involves" }, actor);
    return item.id;
  });
}

export async function deleteLabReport(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const found = await client.query(`SELECT 1 FROM health_lab_reports WHERE item_id = $1`, [id]);
    if (!found.rowCount) throw new AppError("NOT_FOUND");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "health.record_deleted", target: id, details: { kind: "lab_report" }, ...meta });
  });
}

// ── Génome ─────────────────────────────────────────────────────────────────

/** Le plus gros fichier brut accepté (un export complet fait 15 à 30 Mo). */
export const MAX_GENOME_BYTES = 40 * 1024 * 1024;

export type GenomeSummary = {
  provider: GenomeProvider;
  providerLabel: string;
  testedOn: string | null;
  snpCount: number;
  uploadedAt: Date;
};

export type GenomeMarker = { id: string; rsid: string; label: string | null; note: string | null; genotype: string | null };

const pack = (compact: string) => gzipSync(Buffer.from(compact, "utf8")).toString("base64");
const unpack = (packed: string) => gunzipSync(Buffer.from(packed, "base64")).toString("utf8");

export const genomeUploadSchema = z.object({
  provider: z.enum(Object.keys(GENOME_PROVIDERS) as [GenomeProvider, ...GenomeProvider[]]).nullish(),
  testedOn: dateSchema.nullish().transform((v) => v ?? null),
});

export async function getGenome(db: Queryable, keyring: Keyring): Promise<GenomeSummary | null> {
  const row = (
    await db.query<{ provider_enc: string; tested_on: string | null; snp_count: number; uploaded_at: Date }>(
      `SELECT provider_enc, tested_on::text, snp_count, uploaded_at FROM health_genome WHERE id`,
    )
  ).rows[0];
  if (!row) return null;
  const provider = open(keyring, row.provider_enc, HEALTH_CONTEXT.genomeProvider) as GenomeProvider;
  return {
    provider,
    providerLabel: GENOME_PROVIDERS[provider] ?? provider,
    testedOn: row.tested_on,
    snpCount: row.snp_count,
    uploadedAt: row.uploaded_at,
  };
}

/** Le texte compact du génome, déchiffré (seulement pour retrouver des marqueurs). */
async function genomeCompact(db: Queryable, keyring: Keyring): Promise<string | null> {
  const row = (await db.query<{ genotypes_enc: string }>(`SELECT genotypes_enc FROM health_genome WHERE id`)).rows[0];
  return row ? unpack(open(keyring, row.genotypes_enc, HEALTH_CONTEXT.genomeData)!) : null;
}

/**
 * Enregistre le fichier brut (il remplace le précédent) et relit le génotype
 * des marqueurs suivis. Le fichier lui-même n'est pas gardé : seulement
 * « rsid génotype », compressé puis chiffré.
 */
export async function saveGenome(
  db: Queryable,
  keyring: Keyring,
  fileText: string,
  // Les champs arrivent d'un formulaire : le schéma les vérifie ici.
  input: { provider?: string | null; testedOn?: string | null },
  actor: Actor,
  meta: Meta = {},
): Promise<{ snpCount: number; unreadable: number; provider: GenomeProvider }> {
  const options = genomeUploadSchema.parse(input);
  const parsed = parseRawGenome(fileText);
  if (parsed.count < 100) throw new AppError("INVALID_INPUT", "ce fichier ne ressemble pas à des données génétiques brutes");
  const provider = options.provider ?? parsed.provider;
  await withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO health_genome (id, provider_enc, tested_on, snp_count, genotypes_enc) VALUES (true, $1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET provider_enc = EXCLUDED.provider_enc, tested_on = EXCLUDED.tested_on,
              snp_count = EXCLUDED.snp_count, genotypes_enc = EXCLUDED.genotypes_enc, uploaded_at = now()`,
      [
        seal(keyring, provider, HEALTH_CONTEXT.genomeProvider),
        options.testedOn,
        parsed.count,
        seal(keyring, pack(parsed.compact), HEALTH_CONTEXT.genomeData),
      ],
    );
    await refreshMarkers(client, keyring, parsed.compact);
    await emitEvent(client, { type: "health.record_changed", actor, payload: { part: "genome", action: "updated" } });
    await audit(client, { actor, action: "health.genome_uploaded", target: "genome", details: { snps: parsed.count }, ...meta });
  });
  return { snpCount: parsed.count, unreadable: parsed.unreadable, provider };
}

export async function deleteGenome(db: Queryable, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM health_genome WHERE id`);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "aucun fichier génétique");
    // Sans fichier, un génotype gardé à part n'aurait plus de source : il part aussi.
    await client.query(`UPDATE health_genome_markers SET genotype_enc = NULL`);
    await emitEvent(client, { type: "health.record_changed", actor, payload: { part: "genome", action: "deleted" } });
    await audit(client, { actor, action: "health.genome_deleted", target: "genome", details: {}, ...meta });
  });
}

async function refreshMarkers(client: Queryable, keyring: Keyring, compact: string): Promise<void> {
  const markers = (await client.query<{ id: string; rsid_enc: string }>(`SELECT id, rsid_enc FROM health_genome_markers`)).rows;
  for (const m of markers) {
    const genotype = lookupGenotype(compact, open(keyring, m.rsid_enc, HEALTH_CONTEXT.markerRsid(m.id))!);
    await client.query(`UPDATE health_genome_markers SET genotype_enc = $2 WHERE id = $1`, [
      m.id,
      seal(keyring, genotype, HEALTH_CONTEXT.markerGenotype(m.id)),
    ]);
  }
}

export const markerSchema = z.object({
  rsid: z.string().trim().transform(normalizeRsid).refine(isRsid, "identifiant attendu : rs suivi de chiffres (rs4988235)"),
  label: text(120),
  note: text(2000),
});

export async function listGenomeMarkers(db: Queryable, keyring: Keyring): Promise<GenomeMarker[]> {
  const rows = (
    await db.query<{ id: string; rsid_enc: string; label_enc: string | null; note_enc: string | null; genotype_enc: string | null }>(
      `SELECT id, rsid_enc, label_enc, note_enc, genotype_enc FROM health_genome_markers ORDER BY created_at`,
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    rsid: open(keyring, r.rsid_enc, HEALTH_CONTEXT.markerRsid(r.id))!,
    label: open(keyring, r.label_enc, HEALTH_CONTEXT.markerLabel(r.id)),
    note: open(keyring, r.note_enc, HEALTH_CONTEXT.markerNote(r.id)),
    genotype: open(keyring, r.genotype_enc, HEALTH_CONTEXT.markerGenotype(r.id)),
  }));
}

export async function addGenomeMarker(db: Queryable, keyring: Keyring, input: z.input<typeof markerSchema>, actor: Actor): Promise<string> {
  const data = markerSchema.parse(input);
  const existing = await listGenomeMarkers(db, keyring);
  if (existing.some((m) => m.rsid === data.rsid)) throw new AppError("CONFLICT", "ce marqueur est déjà suivi");
  const compact = await genomeCompact(db, keyring);
  const genotype = compact ? lookupGenotype(compact, data.rsid) : null;
  const id = crypto.randomUUID();
  await withTransaction(db, async (client) => {
    await client.query(`INSERT INTO health_genome_markers (id, rsid_enc, label_enc, note_enc, genotype_enc) VALUES ($1, $2, $3, $4, $5)`, [
      id,
      seal(keyring, data.rsid, HEALTH_CONTEXT.markerRsid(id)),
      seal(keyring, data.label, HEALTH_CONTEXT.markerLabel(id)),
      seal(keyring, data.note, HEALTH_CONTEXT.markerNote(id)),
      seal(keyring, genotype, HEALTH_CONTEXT.markerGenotype(id)),
    ]);
    await emitEvent(client, { type: "health.record_changed", actor, payload: { part: "marker", action: "created" } });
  });
  return id;
}

export async function deleteGenomeMarker(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM health_genome_markers WHERE id = $1`, [id]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND");
    await emitEvent(client, { type: "health.record_changed", actor, payload: { part: "marker", action: "deleted" } });
    await audit(client, { actor, action: "health.record_deleted", target: id, details: { kind: "genome_marker" }, ...meta });
  });
}
