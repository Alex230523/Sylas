import { randomUUID } from "node:crypto";
import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isLocalDate } from "../../lib/time";
import { MEASURES, OBSERVATION_KINDS, type ObservationKind } from "./catalog";
import { DEVICE_CATEGORIES, DEVICE_PATHS, type DeviceCategory, type DevicePath } from "./device-format";
import { readObservations, removeObservation, reprojectWeightDays, type Observation, type ObservationSource } from "./observations";
import { HEALTH_CONTEXT, open, seal } from "./secure";

/**
 * Centre des appareils de santé (lot B) : les appareils qu'Alex utilise, par
 * quel chemin leurs mesures arrivent, et ce qui est RÉELLEMENT reçu d'eux.
 *
 * Une fiche est une note d'Alex : elle ne branche rien et n'invente aucune
 * donnée. Ce qui est reçu se lit dans les observations, par leur provenance.
 * Tout le contenu d'une fiche est chiffré : elle dit quel appareil de santé
 * Alex possède.
 */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => v || null);

export const deviceSchema = z.object({
  alias: z.string().trim().min(1).max(80),
  category: z.enum(Object.keys(DEVICE_CATEGORIES) as [DeviceCategory, ...DeviceCategory[]]),
  brand: text(80),
  model: text(80),
  path: z.enum(Object.keys(DEVICE_PATHS) as [DevicePath, ...DevicePath[]]),
  /** Le nom sous lequel la source nomme cet appareil dans les observations reçues (choisi dans la liste, jamais deviné). */
  origin: text(120),
  /** Coût récurrent tel qu'Alex le note (« 9,99 € par mois »), et sa prochaine échéance. */
  recurringCost: text(80),
  renewsOn: z
    .string()
    .nullable()
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || isLocalDate(v), "date attendue : AAAA-MM-JJ"),
  notes: text(1000),
  /**
   * L'objet de l'inventaire qui correspond à cet appareil (garantie, facture, pièce). Le lien n'est écrit qu'ici, dans
   * la fiche chiffrée : l'inventaire, lui, ne sait pas qu'un de ses objets est un appareil de santé.
   */
  inventoryItemId: z
    .uuid()
    .nullable()
    .optional()
    .transform((v) => v || null),
  /**
   * Les mesures pour lesquelles cet appareil fait foi (ADR 0065) : quand une autre source donne la même mesure le
   * même jour, c'est la sienne qui compte pour la valeur du jour. Demande un nom dans les mesures reçues.
   */
  authoritativeFor: z
    .array(z.enum(OBSERVATION_KINDS))
    .max(OBSERVATION_KINDS.length)
    .default([])
    .transform((kinds) => OBSERVATION_KINDS.filter((kind) => kinds.includes(kind))),
});
export type DeviceInput = z.input<typeof deviceSchema>;
export { DEVICE_CATEGORIES, DEVICE_PATHS, type DeviceCategory, type DevicePath } from "./device-format";
export type Device = z.output<typeof deviceSchema> & { id: string; updatedAt: Date };

export const MAX_DEVICES = 40;

export async function listDevices(db: Queryable, keyring: Keyring): Promise<Device[]> {
  const rows = (
    await db.query<{ id: string; data_encrypted: string; updated_at: Date }>(
      `SELECT id, data_encrypted, updated_at FROM health_devices ORDER BY created_at`,
    )
  ).rows;
  return rows.map((r) => {
    const stored = JSON.parse(open(keyring, r.data_encrypted, HEALTH_CONTEXT.device(r.id))!) as Omit<
      z.output<typeof deviceSchema>,
      "authoritativeFor"
    > & {
      authoritativeFor?: ObservationKind[];
      inventoryItemId?: string | null;
    };
    // Une fiche d'avant l'ADR 0065 n'a pas la liste : elle ne fait foi pour rien.
    return {
      ...stored,
      authoritativeFor: stored.authoritativeFor ?? [],
      inventoryItemId: stored.inventoryItemId ?? null,
      id: r.id,
      updatedAt: r.updated_at,
    };
  });
}

/** Crée (`id` nul) ou modifie une fiche d'appareil. */
export async function saveDevice(db: Queryable, keyring: Keyring, id: string | null, input: DeviceInput, actor: Actor): Promise<string> {
  const data = deviceSchema.parse(input);
  const creating = !id;
  if (data.authoritativeFor.includes("blood_pressure")) {
    throw new AppError("INVALID_INPUT", "une tension se lit prise par prise : aucun appareil ne fait foi pour elle");
  }
  if (data.authoritativeFor.length && !data.origin) {
    throw new AppError("INVALID_INPUT", "pour faire foi, l'appareil doit avoir un nom dans les mesures reçues");
  }
  return withTransaction(db, async (client) => {
    // Une seule fiche fait foi pour une mesure : sinon, laquelle croire ?
    if (data.inventoryItemId) {
      const found = await client.query(
        `SELECT 1 FROM inventory_objects o JOIN items i ON i.id = o.item_id WHERE o.item_id = $1 AND i.archived_at IS NULL`,
        [data.inventoryItemId],
      );
      if (!found.rowCount) throw new AppError("INVALID_INPUT", "cet objet n'est pas dans l'inventaire");
    }
    const existing = await listDevices(client, keyring);
    const others = existing.filter((d) => d.id !== id);
    const before = existing.find((d) => d.id === id);
    for (const kind of data.authoritativeFor) {
      const taken = others.find((d) => d.authoritativeFor.includes(kind));
      if (taken) {
        throw new AppError(
          "INVALID_INPUT",
          `« ${taken.alias} » fait déjà foi pour ${MEASURES[kind].label.toLowerCase()} : retire-le d'abord de sa fiche`,
        );
      }
    }
    if (id) {
      const updated = await client.query(`UPDATE health_devices SET data_encrypted = $2, updated_at = now() WHERE id = $1`, [
        id,
        seal(keyring, JSON.stringify(data), HEALTH_CONTEXT.device(id)),
      ]);
      if (!updated.rowCount) throw new AppError("NOT_FOUND");
    } else {
      const count = (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM health_devices`)).rows[0]!.n;
      if (count >= MAX_DEVICES) throw new AppError("INVALID_INPUT", `${MAX_DEVICES} fiches d'appareil au plus`);
      id = randomUUID();
      await client.query(`INSERT INTO health_devices (id, data_encrypted) VALUES ($1, $2)`, [
        id,
        seal(keyring, JSON.stringify(data), HEALTH_CONTEXT.device(id)),
      ]);
    }
    await emitEvent(client, {
      type: "health.record_changed",
      actor,
      payload: { part: "device", action: creating ? "created" : "updated" },
    });
    // Le poids du jour suit la balance qui fait foi : il se recalcule quand elle change (nom ou désignation).
    const ruledWeight = (d: { origin: string | null; authoritativeFor: readonly ObservationKind[] } | undefined) =>
      d?.authoritativeFor.includes("weight") ? d.origin : null;
    if (ruledWeight(before) !== ruledWeight(data)) await reprojectWeightDays(client, keyring);
    return id;
  });
}

type Meta = { ipAddress?: string | null; userAgent?: string | null };

/** Retire la fiche. Les mesures déjà reçues restent : les effacer est un autre geste (`eraseOriginObservations`). */
export async function removeDevice(db: Queryable, keyring: Keyring, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  await withTransaction(db, async (client) => {
    const ruledWeight = (await listDevices(client, keyring)).some((d) => d.id === id && d.origin && d.authoritativeFor.includes("weight"));
    const removed = await client.query(`DELETE FROM health_devices WHERE id = $1`, [id]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND");
    // La balance qui faisait foi s'en va : le poids du jour redevient la dernière pesée, toutes sources confondues.
    if (ruledWeight) await reprojectWeightDays(client, keyring);
    await emitEvent(client, { type: "health.record_changed", actor, payload: { part: "device", action: "deleted" } });
    await audit(client, { actor, action: "health.record_deleted", target: id, details: { kind: "device" }, ...meta });
  });
}

export type OriginSummary = {
  source: ObservationSource;
  origin: string | null;
  kinds: { kind: ObservationKind; label: string; count: number; lastDay: string }[];
  lastDay: string;
  count: number;
};

const sameOrigin = (a: { source: string; origin: string | null }, b: { source: string; origin: string | null }) =>
  a.source === b.source && a.origin === b.origin;

/** Ce qui est réellement reçu, par provenance (source d'entrée et appareil tel que la source le nomme). Fonction pure. */
export function summarizeOrigins(observations: readonly Observation[]): OriginSummary[] {
  const result: OriginSummary[] = [];
  for (const o of observations) {
    let entry = result.find((e) => sameOrigin(e, o));
    if (!entry) {
      entry = { source: o.source, origin: o.origin, kinds: [], lastDay: o.day, count: 0 };
      result.push(entry);
    }
    entry.count++;
    if (o.day > entry.lastDay) entry.lastDay = o.day;
    let kind = entry.kinds.find((k) => k.kind === o.kind);
    if (!kind) {
      kind = { kind: o.kind, label: MEASURES[o.kind].label, count: 0, lastDay: o.day };
      entry.kinds.push(kind);
    }
    kind.count++;
    if (o.day > kind.lastDay) kind.lastDay = o.day;
  }
  for (const e of result) e.kinds.sort((a, b) => a.label.localeCompare(b.label, "fr"));
  return result.sort((a, b) => b.lastDay.localeCompare(a.lastDay));
}

export type DeviceStatus = "receiving" | "no_data" | "manual_only" | "unverified";
export const DEVICE_STATUS_LABELS: Record<DeviceStatus, string> = {
  receiving: "Des mesures reçues",
  no_data: "Noté, aucune mesure reçue",
  manual_only: "Saisie à la main seulement",
  unverified: "À vérifier",
};

/**
 * L'état d'une fiche, d'après ce qui est reçu et rien d'autre : « des mesures
 * reçues » seulement si des observations portent sa provenance. Jamais
 * « branché » ni « testé » sur la foi de la fiche.
 */
export function deviceStatus(
  device: Pick<Device, "path" | "origin">,
  origins: readonly OriginSummary[],
): { status: DeviceStatus; received: OriginSummary | null } {
  const received = device.origin ? (origins.find((o) => o.origin === device.origin && o.source !== "manual") ?? null) : null;
  if (received) return { status: "receiving", received };
  if (device.path === "manual") return { status: "manual_only", received: null };
  if (device.path === "unverified") return { status: "unverified", received: null };
  return { status: "no_data", received: null };
}

export const eraseOriginSchema = z.object({
  source: z.enum(["apple_health", "garmin", "file"]),
  origin: z.string().trim().min(1).max(120),
});

/**
 * Efface toutes les observations d'une provenance (un appareil tel que la
 * source le nomme). Leur valeur est effacée et elles ne reviennent pas à un
 * renvoi. Geste distinct de « retirer la fiche », avec sa propre confirmation.
 */
export async function eraseOriginObservations(
  db: Queryable,
  keyring: Keyring,
  input: z.input<typeof eraseOriginSchema>,
  actor: Actor,
): Promise<number> {
  const target = eraseOriginSchema.parse(input);
  return withTransaction(db, async (client) => {
    const all = await readObservations(client, keyring, { from: "1900-01-01", to: "2200-12-31" });
    const matching = all.filter((o) => sameOrigin(o, target));
    for (const o of matching) await removeObservation(client, keyring, o.id, actor);
    return matching.length;
  });
}
