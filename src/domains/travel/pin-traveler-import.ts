import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { linkItems, unlinkItems } from "../../lib/items/links";
import { localDate } from "../../lib/time";
import { countryName } from "./countries";
import type { PlaceKind } from "./format";
import { haversineKm } from "./geo";
import {
  MAX_ROWS,
  mentionsIn,
  normName,
  parsePinTravelerExport,
  type Anomaly,
  type ParsedExport,
  type ParsedFile,
  type PinGroups,
  type PinRow,
  type TripStopRow,
} from "./pin-traveler";
import { personalContextId } from "./places";
import { addStop, createTrip } from "./trips";

/**
 * Import d'un export Pin Traveler dans la base (atlas personnel, 24/12/2026).
 *
 * Trois temps, toujours dans cet ordre :
 *   1. l'aperçu (`previewPinTravelerImport`) lit les fichiers, les compare à ce
 *      que SYLAS connaît et dit ce qui serait créé, rapproché, mis à jour,
 *      laissé en attente ou rejeté — sans rien écrire ;
 *   2. l'import (`applyPinTravelerImport`) refait ce calcul dans sa transaction
 *      et écrit un LOT : chaque création, rapprochement ou changement y est
 *      noté avec l'état d'avant et d'après ;
 *   3. l'annulation (`undoImportBatch`) ne retire que les apports du lot : un
 *      lieu qu'Alex a corrigé depuis, ou relié à autre chose, est gardé.
 *
 * Pin Traveler reste la source des lieux qu'Alex y a saisis, mais ne gagne
 * jamais contre SYLAS : une correction d'Alex n'est pas écrasée par un
 * réimport, une ligne disparue de l'export ne supprime rien, un lieu qu'Alex a
 * retiré ne revient pas.
 */

/** En dessous : la même ville qu'un lieu déjà connu (photos, trajets, saisie). */
const SAME_PLACE_KM = 25;
/** En dessous : la même épingle, renommée dans Pin Traveler. */
const RENAMED_KM = 0.05;

const fingerprint = z.string().min(1).max(600);

export const importOptionsSchema = z.object({
  /** « Confirmer comme visités les lieux hors liste de souhaits sans visite datée ». */
  confirmUndated: z.boolean().default(false),
  /** Les exceptions à cette confirmation : elles restent « À confirmer ». */
  exceptions: z.array(fingerprint).max(MAX_ROWS).default([]),
  /** Doublons probables, par empreinte de la ligne en trop : attendre, garder les deux, fusionner. */
  duplicates: z.record(fingerprint, z.enum(["defer", "keep", "merge"])).default({}),
  /** Lignes qu'Alex écarte de ce lot. */
  excluded: z.array(fingerprint).max(MAX_ROWS).default([]),
  /** Liens confirmés entre un voyage et un lieu nommé dans la note d'une étape (clé donnée par l'aperçu). */
  mentions: z.array(z.string().min(1).max(900)).max(2000).default([]),
});
export type ImportOptions = z.infer<typeof importOptionsSchema>;

export const importInputSchema = z.object({
  files: z
    .array(z.object({ name: z.string().trim().min(1).max(200), text: z.string().max(20_000_000) }))
    .min(1)
    .max(6),
  options: importOptionsSchema.prefault({}),
});

export type PinOutcome = "new" | "known" | "matched" | "renamed" | "merged" | "deferred" | "excluded" | "removed";
export type PinPresence = "dated" | "confirmed" | "to_confirm" | "wishlist";

export type PinPlan = {
  fingerprint: string;
  file: string;
  line: number;
  name: string;
  countryCode: string | null;
  kind: PlaceKind;
  latitude: number | null;
  longitude: number | null;
  outcome: PinOutcome;
  presence: PinPresence;
  /** Concernée par la case « confirmer comme visités » (ni souhait, ni visite datée, ni visite comptée). */
  confirmable: boolean;
  /** Un lieu connu passe de « À confirmer » à « confirmé ». */
  confirms: boolean;
  placeId: string | null;
  note: string | null;
};

export type StopPlan = {
  line: number;
  fingerprint: string;
  name: string;
  arriveOn: string | null;
  leaveOn: string | null;
  nights: number | null;
  /** Le lieu de l'étape : une épingle du lot, un lieu déjà connu, ou un lieu à créer. */
  target: "pin" | "existing" | "new";
  placeId: string | null;
  /** Lieux nommés dans la note de l'étape : des liens à confirmer, jamais une étape de plus. */
  mentions: MentionPlan[];
};

export type MentionPlan = {
  /** À renvoyer dans `options.mentions` pour confirmer le lien. */
  key: string;
  name: string;
  /** Le lieu visé : une épingle du lot (empreinte) ou un lieu déjà connu. */
  fingerprint: string | null;
  placeId: string | null;
  /** Le voyage mentionne déjà ce lieu. */
  linked: boolean;
};

export type TripPlan = {
  fingerprint: string;
  file: string;
  line: number;
  title: string;
  startsOn: string;
  endsOn: string;
  nights: number;
  outcome: "new" | "known" | "removed";
  /** Le voyage déjà en base, quand un lot précédent l'a créé. */
  tripId: string | null;
  stops: StopPlan[];
};

export type PreviewCounts = {
  rows: number;
  created: number;
  matched: number;
  updated: number;
  known: number;
  deferred: number;
  excluded: number;
  rejected: number;
  toConfirm: number;
  confirmed: number;
  dated: number;
  wishlist: number;
  /** Codes de pays présents dans les fichiers : la couverture de l'export, pas les pays visités. */
  countriesInFiles: number;
  tripsCreated: number;
  tripsKnown: number;
  stops: number;
  /** Liens « mentionne » confirmés dans ce lot, pas encore en base. */
  links: number;
};

export type ImportPreview = {
  files: (ParsedFile & { alreadyImported: boolean; sameContent: boolean })[];
  pins: PinPlan[];
  trips: TripPlan[];
  anomalies: Anomaly[];
  groups: PinGroups;
  counts: PreviewCounts;
};

type KnownRef = { placeId: string; archived: boolean; presence: string | null; dated: boolean; title: string; sourceName: string | null };
type KnownPlace = {
  id: string;
  title: string;
  city: string | null;
  countryCode: string | null;
  latitude: number | null;
  longitude: number | null;
};

const distance = (a: { latitude: number | null; longitude: number | null }, b: { latitude: number | null; longitude: number | null }) =>
  a.latitude === null || a.longitude === null || b.latitude === null || b.longitude === null
    ? null
    : haversineKm({ latitude: a.latitude, longitude: a.longitude }, { latitude: b.latitude, longitude: b.longitude });

async function plan(db: Queryable, parsed: ParsedExport, options: ImportOptions): Promise<ImportPreview> {
  const seenFiles = (
    await db.query<{ sha256: string; content_key: string }>(
      `SELECT f.sha256, f.content_key FROM travel_import_files f JOIN travel_import_batches b ON b.id = f.batch_id
        WHERE b.undone_at IS NULL AND (f.sha256 = ANY($1::text[]) OR f.content_key = ANY($2::text[]))`,
      [parsed.files.map((f) => f.sha256), parsed.files.map((f) => f.contentKey)],
    )
  ).rows;
  const files = parsed.files.map((f) => ({
    ...f,
    alreadyImported: seenFiles.some((s) => s.sha256 === f.sha256),
    sameContent: f.dataRows > 0 && seenFiles.some((s) => s.content_key === f.contentKey),
  }));

  // Ce que les lots précédents ont déjà relié : empreinte → lieu (le plus récent gagne).
  const refs = new Map<string, KnownRef & { latitude: number | null; longitude: number | null; countryCode: string | null }>();
  for (const r of (
    await db.query<{
      fingerprint: string;
      place_id: string;
      archived: boolean;
      presence: string | null;
      dated: boolean;
      title: string;
      source_name: string | null;
      latitude: number | null;
      longitude: number | null;
      country_code: string | null;
    }>(
      `SELECT r.fingerprint, r.entity_id::text AS place_id, i.archived_at IS NOT NULL AS archived, p.presence,
              p.first_visited_on IS NOT NULL AS dated, i.title, r.source_fields->>'name' AS source_name,
              (r.source_fields->>'latitude')::float8 AS latitude, (r.source_fields->>'longitude')::float8 AS longitude,
              p.country_code
         FROM travel_import_refs r JOIN items i ON i.id = r.entity_id JOIN places p ON p.item_id = r.entity_id
        WHERE r.entity = 'place'
        ORDER BY r.id`,
    )
  ).rows) {
    refs.set(r.fingerprint, {
      placeId: r.place_id,
      archived: r.archived,
      presence: r.presence,
      dated: r.dated,
      title: r.title,
      sourceName: r.source_name,
      latitude: r.latitude,
      longitude: r.longitude,
      countryCode: r.country_code,
    });
  }
  const tripRefs = new Map<string, { id: string; archived: boolean }>();
  for (const r of (
    await db.query<{ fingerprint: string; id: string; archived: boolean }>(
      `SELECT r.fingerprint, r.entity_id::text AS id, i.archived_at IS NOT NULL AS archived
         FROM travel_import_refs r JOIN items i ON i.id = r.entity_id
        WHERE r.entity = 'trip' ORDER BY r.id`,
    )
  ).rows)
    tripRefs.set(r.fingerprint, { id: r.id, archived: r.archived });
  const mentioned = new Set(
    (
      await db.query<{ trip_id: string; place_id: string }>(
        `SELECT from_item_id::text AS trip_id, to_item_id::text AS place_id FROM item_links
          WHERE relation = 'mentions' AND from_item_id = ANY($1::uuid[])`,
        [[...tripRefs.values()].map((t) => t.id)],
      )
    ).rows.map((l) => `${l.trip_id}>${l.place_id}`),
  );

  const places = (
    await db.query<KnownPlace>(
      `SELECT p.item_id::text AS id, i.title, p.city, p.country_code AS "countryCode", p.latitude, p.longitude
         FROM places p JOIN items i ON i.id = p.item_id WHERE i.archived_at IS NULL`,
    )
  ).rows;
  const byCountry = new Map<string, KnownPlace[]>();
  for (const p of places) byCountry.set(p.countryCode ?? "", [...(byCountry.get(p.countryCode ?? "") ?? []), p]);
  const referenced = new Set([...refs.values()].map((r) => r.placeId));

  const tripPlans: TripPlan[] = [];
  const dated = new Set<string>();
  for (const trip of parsed.trips) {
    const known = tripRefs.get(trip.fingerprint);
    const outcome = known ? (known.archived ? "removed" : "known") : "new";
    if (outcome === "new") for (const stop of trip.stops) if (stop.arriveOn || stop.leaveOn) dated.add(stop.fingerprint);
    tripPlans.push({
      fingerprint: trip.fingerprint,
      file: trip.file,
      line: trip.line,
      title: trip.title,
      startsOn: trip.startsOn,
      endsOn: trip.endsOn,
      nights: trip.nights,
      outcome,
      tripId: known?.id ?? null,
      stops: [],
    });
  }

  const excluded = new Set(options.excluded);
  const exceptions = new Set(options.exceptions);
  const laterOfProbable = new Map<string, string>();
  for (const group of parsed.groups.probable) {
    // L'ancre est le lieu déjà connu s'il y en a un, sinon la première ligne : l'ordre du fichier ne change pas la question posée.
    const anchor = group.find((fp) => refs.has(fp) && !refs.get(fp)!.archived) ?? group[0]!;
    for (const fp of group) if (fp !== anchor) laterOfProbable.set(fp, anchor);
  }
  const fileFingerprints = new Set(parsed.pins.map((p) => p.fingerprint));

  // Empreintes connues absentes de ce fichier : une épingle renommée, ou simplement retirée de l'export.
  const orphans = new Map<string, [string, KnownRef & { latitude: number | null; longitude: number | null }][]>();
  for (const entry of refs) {
    if (entry[1].archived || fileFingerprints.has(entry[0])) continue;
    const key = entry[1].countryCode ?? "";
    orphans.set(key, [...(orphans.get(key) ?? []), entry]);
  }

  const pins: PinPlan[] = [];
  const byFingerprint = new Map<string, PinPlan>();
  const used = new Set<string>();
  for (const pin of parsed.pins) {
    if (byFingerprint.has(pin.fingerprint)) continue;
    const confirmable = pin.wishlisted !== true && !dated.has(pin.fingerprint) && (pin.visits ?? 0) === 0;
    const presence: PinPresence =
      pin.wishlisted === true
        ? "wishlist"
        : dated.has(pin.fingerprint)
          ? "dated"
          : (pin.visits ?? 0) > 0 || (options.confirmUndated && !exceptions.has(pin.fingerprint))
            ? "confirmed"
            : "to_confirm";
    const row: PinPlan = {
      fingerprint: pin.fingerprint,
      file: pin.file,
      line: pin.line,
      name: pin.name,
      countryCode: pin.countryCode,
      kind: pin.kind,
      latitude: pin.latitude,
      longitude: pin.longitude,
      outcome: "new",
      presence,
      confirmable,
      confirms: false,
      placeId: null,
      note: null,
    };
    pins.push(row);
    byFingerprint.set(pin.fingerprint, row);

    const known = refs.get(pin.fingerprint);
    if (excluded.has(pin.fingerprint)) {
      row.outcome = "excluded";
      continue;
    }
    if (known) {
      row.placeId = known.placeId;
      if (known.archived) {
        row.outcome = "removed";
        row.note = "retiré par toi : il ne revient pas";
        continue;
      }
      row.outcome = "known";
      // On ne rétrograde jamais : un lieu daté ou déjà confirmé le reste.
      row.presence = known.dated
        ? "dated"
        : known.presence === "confirmed"
          ? "confirmed"
          : known.presence === "wishlist"
            ? "wishlist"
            : presence;
      row.confirms = known.presence === "to_confirm" && !known.dated && (presence === "confirmed" || presence === "dated");
      continue;
    }
    const first = laterOfProbable.get(pin.fingerprint);
    if (first) {
      const decision = options.duplicates[pin.fingerprint] ?? "defer";
      if (decision === "defer") {
        row.outcome = "deferred";
        row.note = "doublon probable : à trancher";
        continue;
      }
      if (decision === "merge") {
        row.outcome = "merged";
        row.placeId = refs.get(first)?.placeId ?? byFingerprint.get(first)?.placeId ?? null;
        row.note = "fusionné avec l'épingle du même nom";
        continue;
      }
    }
    // La même épingle, renommée dans Pin Traveler : son ancienne empreinte a quitté le fichier.
    const renamed = (orphans.get(pin.countryCode ?? "") ?? []).find(
      ([, r]) => !used.has(r.placeId) && (distance(r, pin) ?? Infinity) <= RENAMED_KM,
    );
    if (renamed) {
      row.outcome = "renamed";
      row.placeId = renamed[1].placeId;
      row.note = `renommé dans Pin Traveler (avant : « ${(renamed[1].sourceName ?? renamed[1].title).slice(0, 80)} »)`;
      used.add(renamed[1].placeId);
      continue;
    }
    // Un lieu déjà là par une autre source (photos, trajets, saisie) : même pays, même nom, pas loin.
    const name = normName(pin.name);
    let best: { place: KnownPlace; km: number } | null = null;
    for (const p of byCountry.get(pin.countryCode ?? "") ?? []) {
      if (referenced.has(p.id) || used.has(p.id)) continue;
      if (normName(p.title) !== name && (!p.city || normName(p.city) !== name)) continue;
      const km = distance(p, pin) ?? 0;
      if (km <= SAME_PLACE_KM && (!best || km < best.km)) best = { place: p, km };
    }
    if (best) {
      row.outcome = "matched";
      row.placeId = best.place.id;
      row.note = "déjà sur ta carte par une autre source";
      used.add(best.place.id);
    }
  }

  // Étapes : l'épingle du même endroit, sinon un lieu connu, sinon un lieu à créer.
  const confirmed = new Set(options.mentions);
  let stops = 0;
  let links = 0;
  for (const [index, trip] of parsed.trips.entries()) {
    const target = tripPlans[index]!;
    for (const stop of trip.stops) {
      stops++;
      const pin = byFingerprint.get(stop.fingerprint) ?? nearestPin(stop, pins);
      const usable = pin && pin.outcome !== "deferred" && pin.outcome !== "excluded" && pin.outcome !== "removed";
      const known = !usable ? refs.get(stop.fingerprint) : undefined;
      // Les lieux que la note nomme : d'abord les épingles du lot, puis les lieux déjà connus du même pays.
      const candidates = [
        ...pins
          .filter((p) => p.countryCode === stop.countryCode && ["new", "known", "matched", "renamed"].includes(p.outcome))
          .map((p) => ({ name: p.name, fingerprint: p.fingerprint as string | null, placeId: p.placeId })),
        ...(byCountry.get(stop.countryCode ?? "") ?? []).map((p) => ({
          name: p.title,
          fingerprint: null as string | null,
          placeId: p.id as string | null,
        })),
      ];
      const mentions = mentionsIn(stop.description, candidates, [stop.name]).map((m) => {
        const linked = Boolean(target.tripId && m.placeId && mentioned.has(`${target.tripId}>${m.placeId}`));
        const key = `${trip.fingerprint}>${normName(m.name)}`.slice(0, 900);
        if (confirmed.has(key) && !linked && target.outcome !== "removed") links++;
        return { key, name: m.name, fingerprint: m.fingerprint, placeId: m.placeId, linked };
      });
      target.stops.push({
        line: stop.line,
        fingerprint: usable ? pin.fingerprint : stop.fingerprint,
        name: stop.name,
        arriveOn: stop.arriveOn,
        leaveOn: stop.leaveOn,
        nights: stop.computedNights ?? stop.nights,
        target: usable ? "pin" : known && !known.archived ? "existing" : "new",
        placeId: usable ? pin.placeId : known && !known.archived ? known.placeId : null,
        mentions,
      });
    }
  }

  const rejected = parsed.anomalies.filter((a) => a.severity === "error" && a.line !== null).length;
  const active = pins.filter((p) => ["new", "known", "matched", "renamed"].includes(p.outcome));
  return {
    files,
    pins,
    trips: tripPlans,
    anomalies: parsed.anomalies,
    groups: parsed.groups,
    counts: {
      rows: parsed.files.reduce((n, f) => n + f.dataRows, 0),
      created: pins.filter((p) => p.outcome === "new").length,
      matched: pins.filter((p) => p.outcome === "matched" || p.outcome === "merged").length,
      updated: pins.filter((p) => p.outcome === "renamed" || p.confirms).length,
      known: pins.filter((p) => p.outcome === "known" && !p.confirms).length,
      deferred: pins.filter((p) => p.outcome === "deferred").length,
      excluded: pins.filter((p) => p.outcome === "excluded").length,
      rejected,
      toConfirm: active.filter((p) => p.presence === "to_confirm").length,
      confirmed: active.filter((p) => p.presence === "confirmed").length,
      dated: active.filter((p) => p.presence === "dated").length,
      wishlist: active.filter((p) => p.presence === "wishlist").length,
      countriesInFiles: new Set(parsed.pins.map((p) => p.countryCode).filter(Boolean)).size,
      tripsCreated: tripPlans.filter((t) => t.outcome === "new").length,
      tripsKnown: tripPlans.filter((t) => t.outcome !== "new").length,
      stops,
      links,
    },
  };
}

/** Une étape dont la position diffère de quelques mètres de son épingle : même pays, même nom, à moins d'un kilomètre. */
function nearestPin(stop: TripStopRow, pins: readonly PinPlan[]): PinPlan | undefined {
  const name = normName(stop.name);
  return pins.find((p) => p.countryCode === stop.countryCode && normName(p.name) === name && (distance(p, stop) ?? Infinity) <= 1);
}

/** L'aperçu avant écriture : rien n'est modifié. */
export async function previewPinTravelerImport(db: Queryable, input: z.input<typeof importInputSchema>): Promise<ImportPreview> {
  const data = importInputSchema.parse(input);
  return plan(db, parsePinTravelerExport(data.files), data.options);
}

// ── Écriture d'un lot ─────────────────────────────────────────────────

const PLACE_STATE = `jsonb_build_object('title', i.title, 'kind', p.kind, 'city', p.city, 'region', p.region, 'country_code', p.country_code,
  'latitude', p.latitude, 'longitude', p.longitude, 'first_visited_on', p.first_visited_on, 'last_visited_on', p.last_visited_on,
  'presence', p.presence)`;

const sourceFields = (pin: PinRow) => ({
  file: pin.file,
  name: pin.name,
  alias: pin.alias,
  parent: pin.parent,
  description: pin.description,
  iso: pin.isoRaw,
  localCountry: pin.localCountry,
  stateShort: pin.stateShort,
  stateLong: pin.stateLong,
  latitude: pin.latitude,
  longitude: pin.longitude,
  distanceFromHomeM: pin.distanceFromHomeM,
  wishlisted: pin.wishlisted,
  visits: pin.visits,
  savedPlaces: pin.savedPlaces,
  wishlistedPlaces: pin.wishlistedPlaces,
});

export type ImportReport = { batchId: string | null; counts: PreviewCounts; message: string };

const plural = (n: number, one: string, many: string) => `${n} ${n <= 1 ? one : many}`;

export function importReportText(c: PreviewCounts): string {
  const parts = [plural(c.created, "lieu créé", "lieux créés")];
  if (c.matched) parts.push(plural(c.matched, "rapproché d'un lieu connu", "rapprochés de lieux connus"));
  if (c.updated) parts.push(plural(c.updated, "mis à jour", "mis à jour"));
  if (c.known) parts.push(`${c.known} déjà là`);
  if (c.tripsCreated) parts.push(`${plural(c.tripsCreated, "voyage", "voyages")} (${plural(c.stops, "étape", "étapes")})`);
  if (c.links)
    parts.push(plural(c.links, "lien confirmé vers un lieu nommé dans une note", "liens confirmés vers des lieux nommés dans une note"));
  if (c.toConfirm) parts.push(`${c.toConfirm} à confirmer`);
  if (c.deferred) parts.push(`${c.deferred} en attente de ta décision`);
  if (c.rejected) parts.push(plural(c.rejected, "ligne rejetée", "lignes rejetées"));
  return `${parts.join(" ; ")}. Aucune suppression.`;
}

/**
 * Écrit le lot. Tout ou rien : une erreur n'en laisse aucune trace. Deux
 * imports lancés en même temps passent l'un après l'autre (verrou), le second
 * voit donc ce que le premier a créé et ne le double pas.
 */
export async function applyPinTravelerImport(
  db: Queryable,
  input: z.input<typeof importInputSchema>,
  actor: Actor,
  today = localDate(),
  /** D'où vient le lot : un import d'Alex, ou un dépôt du dossier surveillé qu'il a validé. */
  mode: "manual" | "watched_folder" = "manual",
): Promise<ImportReport> {
  const data = importInputSchema.parse(input);
  const parsed = parsePinTravelerExport(data.files);
  if (!parsed.files.some((f) => f.kind)) throw new AppError("INVALID_INPUT", "aucun de ces fichiers n'est un export Pin Traveler");
  return withTransaction(db, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('sylas.travel.import'))`);
    const preview = await plan(client, parsed, data.options);
    const c = preview.counts;
    const nothing = c.created + c.matched + c.updated + c.tripsCreated + c.links === 0;
    if (nothing) return { batchId: null, counts: c, message: `Rien de nouveau : ${c.known} déjà là. Aucune suppression.` };

    const batchId = (
      await client.query<{ id: string }>(
        `INSERT INTO travel_import_batches (source, mode, options, summary) VALUES ('pin_traveler', $3, $1, $2) RETURNING id`,
        [JSON.stringify(data.options), JSON.stringify(c), mode],
      )
    ).rows[0]!.id;
    for (const f of preview.files) {
      if (!f.kind) continue;
      await client.query(
        `INSERT INTO travel_import_files (batch_id, kind, name, sha256, content_key, data_rows) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT DO NOTHING`,
        [batchId, f.kind, f.name, f.sha256, f.contentKey, f.dataRows],
      );
    }

    const contextId = await personalContextId(client);
    const rows = new Map<string, PinRow>();
    for (const p of parsed.pins) if (!rows.has(p.fingerprint)) rows.set(p.fingerprint, p);
    const placeOf = new Map<string, string>();
    const touched = new Set<string>();
    const ref = (
      entity: "place" | "trip" | "stop" | "link",
      entityId: string,
      fp: string,
      outcome: "created" | "matched" | "updated",
      fields: unknown,
      line: number | null,
      withBefore = false,
    ) =>
      client.query(
        `INSERT INTO travel_import_refs (batch_id, entity, entity_id, fingerprint, outcome, source_fields, line, before)
         VALUES ($1, $2, $3, $4, $5, $6, $7,
                 CASE WHEN $8 THEN (SELECT ${PLACE_STATE} FROM places p JOIN items i ON i.id = p.item_id WHERE p.item_id = $3) END)`,
        [batchId, entity, entityId, fp, outcome, JSON.stringify(fields ?? {}), line, withBefore],
      );
    const newPlace = async (
      pin: {
        name: string;
        kind: PlaceKind;
        countryCode: string | null;
        stateShort: string | null;
        stateLong: string | null;
        latitude: number | null;
        longitude: number | null;
      },
      presence: PinPresence,
    ) => {
      const item = await createItem(client, { kind: "place", title: pin.name, contextId, metadata: { module: "voyages" } }, actor);
      await client.query(
        `INSERT INTO places (item_id, kind, city, region, country_code, latitude, longitude, source, presence)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pin_traveler', $8)`,
        [
          item.id,
          pin.kind,
          pin.kind === "city" ? pin.name.slice(0, 160) : null,
          pin.stateLong ?? pin.stateShort,
          pin.countryCode,
          pin.latitude,
          pin.longitude,
          presence === "dated" ? null : presence,
        ],
      );
      return item.id;
    };

    for (const pin of preview.pins) {
      const source = rows.get(pin.fingerprint)!;
      if (pin.outcome === "new") {
        const id = await newPlace(source, pin.presence);
        placeOf.set(pin.fingerprint, id);
        await ref("place", id, pin.fingerprint, "created", sourceFields(source), pin.line);
      } else if (pin.outcome === "known" && pin.placeId) {
        placeOf.set(pin.fingerprint, pin.placeId);
        if (pin.confirms) {
          await ref("place", pin.placeId, pin.fingerprint, "updated", sourceFields(source), pin.line, true);
          await client.query(`UPDATE places SET presence = 'confirmed' WHERE item_id = $1 AND presence = 'to_confirm'`, [pin.placeId]);
          touched.add(pin.placeId);
        }
      } else if (pin.outcome === "matched" && pin.placeId) {
        placeOf.set(pin.fingerprint, pin.placeId);
        await ref("place", pin.placeId, pin.fingerprint, "matched", sourceFields(source), pin.line, true);
        touched.add(pin.placeId);
      } else if (pin.outcome === "renamed" && pin.placeId) {
        placeOf.set(pin.fingerprint, pin.placeId);
        await ref("place", pin.placeId, pin.fingerprint, "updated", sourceFields(source), pin.line, true);
        touched.add(pin.placeId);
        // Le nom d'Alex gagne : on ne suit le nouveau nom que s'il n'avait pas touché à l'ancien.
        const previous = (
          await client.query<{ title: string; old: string | null }>(
            `SELECT i.title, (SELECT r.source_fields->>'name' FROM travel_import_refs r
                               WHERE r.entity = 'place' AND r.entity_id = i.id AND r.batch_id <> $2 ORDER BY r.id DESC LIMIT 1) AS old
               FROM items i WHERE i.id = $1`,
            [pin.placeId, batchId],
          )
        ).rows[0];
        if (previous && previous.old !== null && previous.title === previous.old) {
          await updateItem(client, pin.placeId, { title: source.name }, actor);
          await client.query(`UPDATE places SET city = $2 WHERE item_id = $1 AND kind = 'city'`, [pin.placeId, source.name.slice(0, 160)]);
        }
      } else if (pin.outcome === "merged") {
        const group = preview.groups.probable.find((g) => g.includes(pin.fingerprint)) ?? [];
        const id = pin.placeId ?? group.map((fp) => placeOf.get(fp)).find(Boolean);
        if (id) {
          placeOf.set(pin.fingerprint, id);
          await ref("place", id, pin.fingerprint, "matched", sourceFields(source), pin.line);
        }
      }
    }

    const tripOf = new Map<string, string>();
    for (const [index, trip] of preview.trips.entries()) {
      if (trip.outcome === "known" && trip.tripId) tripOf.set(trip.fingerprint, trip.tripId);
      if (trip.outcome !== "new") continue;
      const source = parsed.trips[index]!;
      const destination = [
        ...new Set(source.stops.map((s) => (s.countryCode ? countryName(s.countryCode) : s.localCountry)).filter(Boolean)),
      ]
        .join(", ")
        .slice(0, 200);
      const tripId = await createTrip(
        client,
        { title: trip.title, destination: destination || null, startsOn: trip.startsOn, endsOn: trip.endsOn },
        actor,
        today,
      );
      tripOf.set(trip.fingerprint, tripId);
      await ref(
        "trip",
        tripId,
        trip.fingerprint,
        "created",
        { title: trip.title, startsOn: trip.startsOn, endsOn: trip.endsOn },
        trip.line,
      );
      for (const [position, stop] of trip.stops.entries()) {
        const row = source.stops[position]!;
        let placeId = placeOf.get(stop.fingerprint) ?? stop.placeId;
        if (!placeId) {
          placeId = await newPlace({ ...row, kind: "city" }, "dated");
          await ref(
            "place",
            placeId,
            stop.fingerprint,
            "created",
            { file: trip.file, name: row.name, latitude: row.latitude, longitude: row.longitude },
            row.line,
          );
        } else if (!touched.has(placeId)) {
          // Un lieu que ce lot n'a pas encore noté reçoit une visite datée : son état d'avant doit pouvoir être rendu.
          const own = await client.query(`SELECT 1 FROM travel_import_refs WHERE batch_id = $1 AND entity = 'place' AND entity_id = $2`, [
            batchId,
            placeId,
          ]);
          if (!own.rowCount) await ref("place", placeId, stop.fingerprint, "updated", { file: trip.file, name: row.name }, row.line, true);
        }
        touched.add(placeId);
        placeOf.set(stop.fingerprint, placeId);
        const stopId = await addStop(
          client,
          tripId,
          { placeId, arriveOn: stop.arriveOn, leaveOn: stop.leaveOn, notes: row.description },
          actor,
          today,
        );
        // Une visite datée remplace « à confirmer » : la présence se lit de nouveau dans les jours.
        await client.query(
          `UPDATE places SET presence = NULL WHERE item_id = $1 AND presence IN ('to_confirm', 'confirmed') AND first_visited_on IS NOT NULL`,
          [placeId],
        );
        await ref("stop", stopId, `${trip.fingerprint}|${position}`, "created", { tripId, placeId }, row.line);
      }
    }

    // Liens confirmés par Alex : le voyage « mentionne » le lieu que la note nomme. Ni étape, ni nuit, ni visite.
    const confirmedMentions = new Set(data.options.mentions);
    for (const trip of preview.trips) {
      const tripId = tripOf.get(trip.fingerprint);
      if (!tripId) continue;
      for (const stop of trip.stops) {
        for (const mention of stop.mentions) {
          if (!confirmedMentions.has(mention.key) || mention.linked) continue;
          const placeId = (mention.fingerprint && placeOf.get(mention.fingerprint)) ?? mention.placeId;
          if (!placeId) continue;
          const { link, created } = await linkItems(client, { fromItemId: tripId, toItemId: placeId, relation: "mentions" }, actor);
          if (created) await ref("link", link.id, mention.key, "created", { tripId, placeId }, stop.line);
        }
      }
    }

    await client.query(
      `UPDATE travel_import_refs r SET after = ${PLACE_STATE}
         FROM places p JOIN items i ON i.id = p.item_id
        WHERE r.batch_id = $1 AND r.entity = 'place' AND p.item_id = r.entity_id`,
      [batchId],
    );
    // Des comptes, jamais un lieu ni une position.
    await emitEvent(client, {
      type: "travel.import_applied",
      actor,
      payload: { places: c.created, matched: c.matched, updated: c.updated, trips: c.tripsCreated },
    });
    await audit(client, {
      actor,
      action: "travel.import_applied",
      target: batchId,
      details: { source: "pin_traveler", places: c.created, trips: c.tripsCreated },
    });
    return { batchId, counts: c, message: importReportText(c) };
  });
}

// ── Historique et annulation ──────────────────────────────────────────

export type ImportBatch = {
  id: string;
  source: "pin_traveler";
  mode: "manual" | "watched_folder";
  createdAt: string;
  undoneAt: string | null;
  files: { kind: string; name: string; dataRows: number }[];
  counts: Partial<PreviewCounts>;
};

export async function listImportBatches(db: Queryable, limit = 30): Promise<ImportBatch[]> {
  return (
    await db.query<{
      id: string;
      mode: "manual" | "watched_folder";
      created_at: Date;
      undone_at: Date | null;
      summary: Partial<PreviewCounts>;
      files: { kind: string; name: string; dataRows: number }[];
    }>(
      `SELECT b.id::text, b.mode, b.created_at, b.undone_at, b.summary,
              coalesce((SELECT jsonb_agg(jsonb_build_object('kind', f.kind, 'name', f.name, 'dataRows', f.data_rows) ORDER BY f.kind)
                          FROM travel_import_files f WHERE f.batch_id = b.id), '[]'::jsonb) AS files
         FROM travel_import_batches b ORDER BY b.created_at DESC, b.id LIMIT $1`,
      [limit],
    )
  ).rows.map((r) => ({
    id: r.id,
    source: "pin_traveler" as const,
    mode: r.mode,
    createdAt: r.created_at.toISOString(),
    undoneAt: r.undone_at?.toISOString() ?? null,
    files: r.files,
    counts: r.summary,
  }));
}

export type UndoReport = {
  /** Lieux et voyages créés par le lot, retirés. */
  placesRemoved: number;
  tripsRemoved: number;
  /** Lieux connus rendus à leur état d'avant (présence, jours de visite, nom). */
  placesRestored: number;
  /** Gardés : modifiés depuis, ou reliés à autre chose (un autre voyage, une tâche, un lot plus récent). */
  placesKept: number;
  tripsKept: number;
  /** Liens « mentionne » posés par le lot, retirés. */
  linksRemoved: number;
};

export function undoReportText(r: UndoReport): string {
  const parts = [
    `${plural(r.placesRemoved, "lieu retiré", "lieux retirés")}`,
    `${plural(r.tripsRemoved, "voyage retiré", "voyages retirés")}`,
  ];
  if (r.linksRemoved) parts.push(plural(r.linksRemoved, "lien retiré", "liens retirés"));
  if (r.placesRestored) parts.push(plural(r.placesRestored, "lieu rendu à son état d'avant", "lieux rendus à leur état d'avant"));
  const kept = r.placesKept + r.tripsKept;
  if (kept) parts.push(`${kept} gardé${kept > 1 ? "s" : ""} (modifié${kept > 1 ? "s" : ""} ou relié${kept > 1 ? "s" : ""} depuis)`);
  return `${parts.join(" ; ")}.`;
}

/**
 * Annule un lot — ou, avec `dryRun`, dit seulement ce que l'annulation ferait.
 * Ne retire que ce que le lot a apporté et qui n'a pas bougé depuis : un lieu
 * corrigé par Alex, relié à un autre voyage, à une tâche ou repris par un lot
 * plus récent est gardé tel quel.
 */
export async function undoImportBatch(
  db: Queryable,
  batchId: string,
  actor: Actor,
  options: { dryRun?: boolean } = {},
): Promise<UndoReport> {
  if (!z.uuid().safeParse(batchId).success) throw new AppError("NOT_FOUND", "lot introuvable");
  return withTransaction(db, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('sylas.travel.import'))`);
    const batch = (
      await client.query<{ undone_at: Date | null }>(`SELECT undone_at FROM travel_import_batches WHERE id = $1 FOR UPDATE`, [batchId])
    ).rows[0];
    if (!batch) throw new AppError("NOT_FOUND", "lot introuvable");
    if (batch.undone_at) throw new AppError("CONFLICT", "ce lot est déjà annulé");

    // Un voyage du lot part s'il est tel que le lot l'a laissé : mêmes titre et dates, mêmes étapes, ni carnet, ni photo, ni lien.
    const trips = (
      await client.query<{ id: string; untouched: boolean; archived: boolean }>(
        `SELECT r.entity_id::text AS id, i.archived_at IS NOT NULL AS archived,
                (i.title = r.source_fields->>'title' AND t.starts_on::text = r.source_fields->>'startsOn'
                 AND t.ends_on::text = r.source_fields->>'endsOn' AND t.journal IS NULL
                 AND NOT EXISTS (SELECT 1 FROM trip_photos ph WHERE ph.trip_id = t.item_id)
                 AND NOT EXISTS (SELECT 1 FROM trip_companions tc WHERE tc.trip_id = t.item_id)
                 AND NOT EXISTS (SELECT 1 FROM item_links l WHERE (l.from_item_id = t.item_id OR l.to_item_id = t.item_id)
                                    AND l.id NOT IN (SELECT entity_id FROM travel_import_refs WHERE batch_id = $1 AND entity = 'link'))
                 AND NOT EXISTS (SELECT 1 FROM trip_stops s WHERE s.trip_id = t.item_id
                                    AND s.id NOT IN (SELECT entity_id FROM travel_import_refs WHERE batch_id = $1 AND entity = 'stop'))
                 AND (SELECT count(*) FROM trip_stops s WHERE s.trip_id = t.item_id)
                     = (SELECT count(*) FROM travel_import_refs x WHERE x.batch_id = $1 AND x.entity = 'stop' AND x.source_fields->>'tripId' = t.item_id::text)
                ) AS untouched
           FROM travel_import_refs r JOIN items i ON i.id = r.entity_id JOIN trips t ON t.item_id = r.entity_id
          WHERE r.batch_id = $1 AND r.entity = 'trip' AND r.outcome = 'created'`,
        [batchId],
      )
    ).rows;
    const tripsToRemove = trips.filter((t) => !t.archived && t.untouched).map((t) => t.id);
    const tripsKept = trips.filter((t) => !t.archived && !t.untouched).length;

    const places = (
      await client.query<{
        ref_id: string;
        id: string;
        outcome: "created" | "matched" | "updated";
        archived: boolean;
        same: boolean;
        changed: boolean;
        linked: boolean;
        before: Record<string, string | number | null> | null;
      }>(
        `SELECT r.id::text AS ref_id, r.entity_id::text AS id, r.outcome, i.archived_at IS NOT NULL AS archived,
                r.after IS NOT DISTINCT FROM ${PLACE_STATE} AS same,
                r.before IS DISTINCT FROM r.after AS changed,
                r.before,
                (EXISTS (SELECT 1 FROM trip_stops s WHERE s.place_id = p.item_id AND NOT (s.trip_id = ANY($2::uuid[])))
                 OR EXISTS (SELECT 1 FROM item_links l WHERE (l.from_item_id = p.item_id OR l.to_item_id = p.item_id)
                              AND l.id NOT IN (SELECT entity_id FROM travel_import_refs WHERE batch_id = $1 AND entity = 'link'))
                 OR EXISTS (SELECT 1 FROM travel_import_refs o JOIN travel_import_batches ob ON ob.id = o.batch_id
                             WHERE o.entity = 'place' AND o.entity_id = p.item_id AND o.batch_id <> $1 AND ob.created_at > b.created_at)) AS linked
           FROM travel_import_refs r JOIN travel_import_batches b ON b.id = r.batch_id
           JOIN items i ON i.id = r.entity_id JOIN places p ON p.item_id = r.entity_id
          WHERE r.batch_id = $1 AND r.entity = 'place'
          ORDER BY r.id`,
        [batchId, tripsToRemove],
      )
    ).rows;
    const created = new Map<string, (typeof places)[number]>();
    const restorable = new Map<string, (typeof places)[number]>();
    for (const p of places) {
      if (p.archived) continue;
      if (p.outcome === "created") created.set(p.id, p);
      else if (p.before && p.changed && !created.has(p.id) && !restorable.has(p.id)) restorable.set(p.id, p);
    }
    const toRemove = [...created.values()].filter((p) => p.same && !p.linked);
    const toRestore = [...restorable.values()].filter((p) => p.same && !p.linked);
    const links = (
      await client.query<{ id: string }>(
        `SELECT l.id::text AS id FROM travel_import_refs r JOIN item_links l ON l.id = r.entity_id WHERE r.batch_id = $1 AND r.entity = 'link'`,
        [batchId],
      )
    ).rows.map((l) => l.id);
    const report: UndoReport = {
      placesRemoved: toRemove.length,
      tripsRemoved: tripsToRemove.length,
      placesRestored: toRestore.length,
      placesKept: created.size - toRemove.length + restorable.size - toRestore.length,
      tripsKept,
      linksRemoved: links.length,
    };
    if (options.dryRun) return report;

    for (const linkId of links) await unlinkItems(client, linkId, actor);
    await client.query(`DELETE FROM travel_import_refs WHERE batch_id = $1 AND entity = 'link'`, [batchId]);
    for (const tripId of tripsToRemove) {
      await client.query(`DELETE FROM trip_stops WHERE trip_id = $1`, [tripId]);
      await archiveItem(client, tripId, actor);
    }
    for (const p of toRestore) {
      const before = p.before!;
      if (typeof before.title === "string") await updateItem(client, p.id, { title: before.title }, actor, { emit: false });
      await client.query(
        `UPDATE places SET presence = $2, first_visited_on = $3::date, last_visited_on = $4::date, city = $5 WHERE item_id = $1`,
        [p.id, before.presence ?? null, before.first_visited_on ?? null, before.last_visited_on ?? null, before.city ?? null],
      );
    }
    for (const p of toRemove) await archiveItem(client, p.id, actor);
    // Les repères de ce qui est parti s'effacent : un réimport recrée ces lieux au lieu de les croire « retirés par Alex ».
    const gone = [...toRemove.map((p) => p.id), ...toRestore.map((p) => p.id), ...tripsToRemove];
    await client.query(
      `DELETE FROM travel_import_refs WHERE batch_id = $1 AND (entity_id = ANY($2::uuid[]) OR entity = 'stop' AND source_fields->>'tripId' = ANY($3::text[]))`,
      [batchId, gone, tripsToRemove],
    );
    await client.query(`UPDATE travel_import_batches SET undone_at = now() WHERE id = $1`, [batchId]);
    await emitEvent(client, {
      type: "travel.import_undone",
      actor,
      payload: {
        places: report.placesRemoved,
        trips: report.tripsRemoved,
        restored: report.placesRestored,
        kept: report.placesKept + report.tripsKept,
      },
    });
    await audit(client, {
      actor,
      action: "travel.import_undone",
      target: batchId,
      details: { places: report.placesRemoved, trips: report.tripsRemoved },
    });
    return report;
  });
}

/** L'essai d'annulation : ce qui partirait et ce qui serait gardé. Lecture seule. */
export function undoImportPreview(db: Queryable, batchId: string): Promise<UndoReport> {
  return undoImportBatch(db, batchId, "system", { dryRun: true });
}
