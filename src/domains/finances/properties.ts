import { z } from "zod";
import { localDaySchema } from "../../lib/dates";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, getItem, updateItem } from "../../lib/items/items";
import { linkItems, unlinkItems } from "../../lib/items/links";
import { patchOf } from "../../lib/patch";
import { localDate } from "../../lib/time";
import {
  CHARGE_CATEGORY_IDS,
  CHARGES_KIND_IDS,
  DEPOSIT_KIND_IDS,
  LEASE_KIND_IDS,
  PERIOD_IDS,
  PROPERTY_KIND_IDS,
  PROPERTY_ROLE_IDS,
  PROPERTY_STAGE_IDS,
  REGION_IDS,
  yearFigures,
  type ChargeCategory,
  type ChargesKind,
  type DepositKind,
  type LeaseKind,
  type Period,
  type PropertyKind,
  type PropertyRole,
  type PropertyStage,
  type Region,
  type YearFigures,
} from "./property-format";
import { cashFigures, equityCents, type CashFigures } from "./property-loan";
import { PEB_CLASSES, type PebClass } from "./property-region";

/**
 * Biens immobiliers (ADR 0068). Un bien est un élément `property` : il se
 * relie donc à un contact, un document, une tâche ou une transaction comme
 * n'importe quel autre élément. Ses baux et ses charges récurrentes ont leur
 * table ; ce qu'il rapporte se calcule à la lecture (`property-format.ts`).
 *
 * Un événement dit ce qui a changé (le bien, un bail, une charge), jamais une
 * adresse, un nom ni un montant.
 */
export type Property = {
  id: string;
  name: string;
  notes: string | null;
  kind: PropertyKind;
  role: PropertyRole;
  stage: PropertyStage;
  usedByMe: boolean;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string;
  region: Region | null;
  surfaceM2: number | null;
  bedrooms: number | null;
  builtYear: number | null;
  acquiredOn: string | null;
  priceCents: number | null;
  feesCents: number | null;
  valueCents: number | null;
  valuedOn: string | null;
  expectedRentCents: number | null;
  sharePct: number;
  /** Certificat PEB (ADR 0072) : classe et fin de validité. */
  pebClass: PebClass | null;
  pebValidUntil: string | null;
  /** Revenu cadastral non indexé. */
  cadastralIncomeCents: number | null;
  createdAt: Date;
};

export type Lease = {
  id: string;
  propertyId: string;
  kind: LeaseKind;
  /** Fiche des Contacts de l'autre partie, quand elle existe encore. */
  counterpartId: string | null;
  counterpartKind: "person" | "organization" | null;
  /** Nom à afficher : celui de la fiche, sinon le nom noté à la main. */
  counterpartName: string | null;
  startsOn: string;
  endsOn: string | null;
  endedOn: string | null;
  rentCents: number;
  chargesCents: number;
  chargesKind: ChargesKind;
  depositCents: number | null;
  depositKind: DepositKind | null;
  paymentDay: number | null;
  noticeMonths: number | null;
  registeredOn: string | null;
  inventoryOn: string | null;
  notes: string | null;
  /** Date de signature : elle fixe le délai d'enregistrement et l'indice de départ (ADR 0072). */
  signedOn: string | null;
  /** Loyer de base du contrat, hors charges ; à défaut, le loyer en cours. */
  baseRentCents: number | null;
  /** Indice santé de départ, une fois relevé. */
  baseIndex: number | null;
  lastIndexedOn: string | null;
};

export type Charge = {
  id: string;
  propertyId: string;
  label: string;
  category: ChargeCategory;
  amountCents: number;
  period: Period;
  recoverable: boolean;
  startsOn: string | null;
  endsOn: string | null;
};

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const euros = z.number().min(0).max(1_000_000_000);
const cents = (value: number | null | undefined) => (value === null || value === undefined ? null : Math.round(value * 100));
const num = (value: string | null) => (value === null ? null : Number(value));

export const propertyInputSchema = z.object({
  name: z.string().trim().min(1, "nom requis").max(200),
  notes: text(5000),
  kind: z.enum(PROPERTY_KIND_IDS).default("appartement"),
  role: z.enum(PROPERTY_ROLE_IDS).default("owner"),
  stage: z.enum(PROPERTY_STAGE_IDS).default("projet"),
  usedByMe: z.boolean().default(false),
  street: text(200),
  postalCode: text(20),
  city: text(100),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "pays : deux lettres (BE, FR…)")
    .default("BE"),
  region: z.enum(REGION_IDS).nullish(),
  surfaceM2: z.number().positive().max(100_000).nullish(),
  bedrooms: z.number().int().min(0).max(50).nullish(),
  builtYear: z.number().int().min(1000).max(2200).nullish(),
  acquiredOn: localDaySchema.nullish(),
  price: euros.nullish(),
  fees: euros.nullish(),
  value: euros.nullish(),
  valuedOn: localDaySchema.nullish(),
  expectedRent: euros.nullish(),
  sharePct: z.number().gt(0).max(100).default(100),
  pebClass: z.enum(PEB_CLASSES).nullish(),
  pebValidUntil: localDaySchema.nullish(),
  cadastralIncome: euros.nullish(),
});
export const propertyPatchSchema = patchOf(propertyInputSchema);

type PropertyRow = {
  item_id: string;
  title: string;
  summary: string | null;
  kind: PropertyKind;
  role: PropertyRole;
  stage: PropertyStage;
  used_by_me: boolean;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  country: string;
  region: Region | null;
  surface_m2: string | null;
  bedrooms: number | null;
  built_year: number | null;
  acquired_on: string | null;
  price_cents: string | null;
  fees_cents: string | null;
  value_cents: string | null;
  valued_on: string | null;
  expected_rent_cents: string | null;
  share_pct: string;
  peb_class: PebClass | null;
  peb_valid_until: string | null;
  cadastral_income_cents: string | null;
  created_at: Date;
};

const SELECT_PROPERTY = `SELECT p.item_id, i.title, i.summary, p.kind, p.role, p.stage, p.used_by_me, p.street, p.postal_code, p.city, p.country,
       p.region, p.surface_m2::text, p.bedrooms, p.built_year, p.acquired_on::text, p.price_cents, p.fees_cents, p.value_cents,
       p.valued_on::text, p.expected_rent_cents, p.share_pct::text, p.peb_class, p.peb_valid_until::text,
       p.cadastral_income_cents, i.created_at
  FROM properties p JOIN items i ON i.id = p.item_id`;

function toProperty(r: PropertyRow): Property {
  return {
    id: r.item_id,
    name: r.title,
    notes: r.summary,
    kind: r.kind,
    role: r.role,
    stage: r.stage,
    usedByMe: r.used_by_me,
    street: r.street,
    postalCode: r.postal_code,
    city: r.city,
    country: r.country,
    region: r.region,
    surfaceM2: num(r.surface_m2),
    bedrooms: r.bedrooms,
    builtYear: r.built_year,
    acquiredOn: r.acquired_on,
    priceCents: num(r.price_cents),
    feesCents: num(r.fees_cents),
    valueCents: num(r.value_cents),
    valuedOn: r.valued_on,
    expectedRentCents: num(r.expected_rent_cents),
    sharePct: Number(r.share_pct),
    pebClass: r.peb_class,
    pebValidUntil: r.peb_valid_until,
    cadastralIncomeCents: num(r.cadastral_income_cents),
    createdAt: r.created_at,
  };
}

/** Les biens, ceux en cours d'abord, puis les projets, puis les anciens. */
export async function listProperties(db: Queryable): Promise<Property[]> {
  return (
    await db.query<PropertyRow>(
      `${SELECT_PROPERTY} WHERE i.archived_at IS NULL
        ORDER BY CASE p.stage WHEN 'actif' THEN 0 WHEN 'projet' THEN 1 ELSE 2 END, i.title LIMIT 500`,
    )
  ).rows.map(toProperty);
}

export async function getProperty(db: Queryable, id: string): Promise<Property | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<PropertyRow>(`${SELECT_PROPERTY} WHERE i.archived_at IS NULL AND p.item_id = $1`, [id])).rows[0];
  return row ? toProperty(row) : null;
}

/** L'entité « perso » d'Alex : un bien est d'abord du patrimoine personnel. */
async function personalContextId(db: Queryable): Promise<string | null> {
  return (await db.query<{ id: string }>(`SELECT id FROM contexts WHERE id = 'perso' AND archived_at IS NULL`)).rows[0]?.id ?? null;
}

/** La région n'a de sens qu'en Belgique : ailleurs, elle est vidée. */
const regionFor = (country: string, region: Region | null | undefined) => (country === "BE" ? (region ?? null) : null);

export async function createProperty(db: Queryable, input: z.input<typeof propertyInputSchema>, actor: Actor): Promise<string> {
  const data = propertyInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      { kind: "property", title: data.name, summary: data.notes, contextId: await personalContextId(client) },
      actor,
    );
    await client.query(
      `INSERT INTO properties (item_id, kind, role, stage, used_by_me, street, postal_code, city, country, region, surface_m2, bedrooms,
                               built_year, acquired_on, price_cents, fees_cents, value_cents, valued_on, expected_rent_cents, share_pct,
                               peb_class, peb_valid_until, cadastral_income_cents)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)`,
      [
        item.id,
        data.kind,
        data.role,
        data.stage,
        data.usedByMe,
        data.street,
        data.postalCode,
        data.city,
        data.country,
        regionFor(data.country, data.region),
        data.surfaceM2 ?? null,
        data.bedrooms ?? null,
        data.builtYear ?? null,
        data.acquiredOn ?? null,
        cents(data.price),
        cents(data.fees),
        cents(data.value),
        data.valuedOn ?? null,
        cents(data.expectedRent),
        data.sharePct,
        data.pebClass ?? null,
        data.pebValidUntil ?? null,
        cents(data.cadastralIncome),
      ],
    );
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: item.id,
      payload: { part: "property", action: "created", kind: data.kind },
    });
    return item.id;
  });
}

export async function updateProperty(db: Queryable, id: string, patch: z.input<typeof propertyPatchSchema>, actor: Actor): Promise<void> {
  const data = propertyPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const row = (await client.query<PropertyRow>(`${SELECT_PROPERTY} WHERE i.archived_at IS NULL AND p.item_id = $1 FOR UPDATE OF p`, [id]))
      .rows[0];
    if (!row) throw new AppError("NOT_FOUND", "bien introuvable");
    const current = toProperty(row);
    if (data.name !== undefined || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.name ? { title: data.name } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
      );
    }
    const pick = <K extends keyof typeof data>(key: K, fallback: unknown) => (data[key] !== undefined ? (data[key] ?? null) : fallback);
    const money = (key: "price" | "fees" | "value" | "expectedRent" | "cadastralIncome", fallback: number | null) =>
      data[key] !== undefined ? cents(data[key]) : fallback;
    const country = data.country ?? current.country;
    const kind = data.kind ?? current.kind;
    await client.query(
      `UPDATE properties SET kind = $2, role = $3, stage = $4, used_by_me = $5, street = $6, postal_code = $7, city = $8, country = $9,
              region = $10, surface_m2 = $11, bedrooms = $12, built_year = $13, acquired_on = $14, price_cents = $15, fees_cents = $16,
              value_cents = $17, valued_on = $18, expected_rent_cents = $19, share_pct = $20, peb_class = $21, peb_valid_until = $22,
              cadastral_income_cents = $23
        WHERE item_id = $1`,
      [
        id,
        kind,
        data.role ?? current.role,
        data.stage ?? current.stage,
        data.usedByMe ?? current.usedByMe,
        pick("street", current.street),
        pick("postalCode", current.postalCode),
        pick("city", current.city),
        country,
        regionFor(country, pick("region", current.region) as Region | null),
        pick("surfaceM2", current.surfaceM2),
        pick("bedrooms", current.bedrooms),
        pick("builtYear", current.builtYear),
        pick("acquiredOn", current.acquiredOn),
        money("price", current.priceCents),
        money("fees", current.feesCents),
        money("value", current.valueCents),
        pick("valuedOn", current.valuedOn),
        money("expectedRent", current.expectedRentCents),
        data.sharePct ?? current.sharePct,
        pick("pebClass", current.pebClass),
        pick("pebValidUntil", current.pebValidUntil),
        money("cadastralIncome", current.cadastralIncomeCents),
      ],
    );
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: id,
      payload: { part: "property", action: "updated", kind },
    });
  });
}

type Meta = { ipAddress?: string | null; userAgent?: string | null };

/** Retire un bien : l'élément est archivé, ses baux et ses charges restent en base avec lui. */
export async function removeProperty(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(db, async (client) => {
    const property = await getProperty(client, id);
    if (!property) throw new AppError("NOT_FOUND", "bien introuvable");
    await archiveItem(client, id, actor);
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: id,
      payload: { part: "property", action: "removed", kind: property.kind },
    });
    await audit(client, { actor, action: "finances.property_removed", target: id, details: { kind: property.kind }, ...meta });
  });
}

// ── Baux ───────────────────────────────────────────────────────────────────

const leaseFields = {
  kind: z.enum(LEASE_KIND_IDS).default("residence_principale"),
  /** Une fiche des Contacts (personne ou organisation)… */
  counterpartId: z.uuid().nullish(),
  /** … ou, à défaut, un simple nom. */
  counterpartName: text(200),
  startsOn: localDaySchema,
  endsOn: localDaySchema.nullish(),
  endedOn: localDaySchema.nullish(),
  rent: euros,
  charges: euros.default(0),
  chargesKind: z.enum(CHARGES_KIND_IDS).default("provision"),
  deposit: euros.nullish(),
  depositKind: z.enum(DEPOSIT_KIND_IDS).nullish(),
  paymentDay: z.number().int().min(1).max(31).nullish(),
  noticeMonths: z.number().int().min(0).max(36).nullish(),
  registeredOn: localDaySchema.nullish(),
  inventoryOn: localDaySchema.nullish(),
  notes: text(5000),
  signedOn: localDaySchema.nullish(),
  baseRent: euros.nullish(),
  baseIndex: z.number().positive().max(100_000).nullish(),
  lastIndexedOn: localDaySchema.nullish(),
};
const leaseShape = z.object(leaseFields);
export const leaseInputSchema = leaseShape;
export const leasePatchSchema = patchOf(leaseShape);

type LeaseRow = {
  id: string;
  property_id: string;
  kind: LeaseKind;
  counterpart_item_id: string | null;
  counterpart_kind: string | null;
  counterpart_title: string | null;
  counterpart_name: string | null;
  starts_on: string;
  ends_on: string | null;
  ended_on: string | null;
  rent_cents: string;
  charges_cents: string;
  charges_kind: ChargesKind;
  deposit_cents: string | null;
  deposit_kind: DepositKind | null;
  payment_day: number | null;
  notice_months: number | null;
  registered_on: string | null;
  inventory_on: string | null;
  notes: string | null;
  signed_on: string | null;
  base_rent_cents: string | null;
  base_index: string | null;
  last_indexed_on: string | null;
};

// Une fiche archivée n'est plus proposée comme lien : le nom noté à la main reste.
const SELECT_LEASE = `SELECT l.id, l.property_id, l.kind, c.id AS counterpart_item_id, c.kind AS counterpart_kind, c.title AS counterpart_title,
       l.counterpart_name, l.starts_on::text, l.ends_on::text, l.ended_on::text, l.rent_cents, l.charges_cents, l.charges_kind,
       l.deposit_cents, l.deposit_kind, l.payment_day, l.notice_months, l.registered_on::text, l.inventory_on::text, l.notes,
       l.signed_on::text, l.base_rent_cents, l.base_index::text, l.last_indexed_on::text
  FROM property_leases l
  JOIN items pi ON pi.id = l.property_id AND pi.archived_at IS NULL
  LEFT JOIN items c ON c.id = l.counterpart_item_id AND c.archived_at IS NULL`;

function toLease(r: LeaseRow): Lease {
  return {
    id: r.id,
    propertyId: r.property_id,
    kind: r.kind,
    counterpartId: r.counterpart_item_id,
    counterpartKind: r.counterpart_kind === "person" || r.counterpart_kind === "organization" ? r.counterpart_kind : null,
    counterpartName: r.counterpart_title ?? r.counterpart_name,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    endedOn: r.ended_on,
    rentCents: Number(r.rent_cents),
    chargesCents: Number(r.charges_cents),
    chargesKind: r.charges_kind,
    depositCents: num(r.deposit_cents),
    depositKind: r.deposit_kind,
    paymentDay: r.payment_day,
    noticeMonths: r.notice_months,
    registeredOn: r.registered_on,
    inventoryOn: r.inventory_on,
    notes: r.notes,
    signedOn: r.signed_on,
    baseRentCents: num(r.base_rent_cents),
    baseIndex: num(r.base_index),
    lastIndexedOn: r.last_indexed_on,
  };
}

/** Les baux d'un bien (ou de tous), le plus récent d'abord. */
export async function listLeases(db: Queryable, propertyId?: string): Promise<Lease[]> {
  return (
    await db.query<LeaseRow>(
      `${SELECT_LEASE} WHERE ($1::uuid IS NULL OR l.property_id = $1) ORDER BY l.starts_on DESC, l.created_at DESC`,
      [propertyId ?? null],
    )
  ).rows.map(toLease);
}

/** Vérifie que l'autre partie est bien une fiche des Contacts, encore là. */
async function checkCounterpart(db: Queryable, id: string | null | undefined): Promise<string | null> {
  if (!id) return null;
  const item = await getItem(db, id);
  if (!item || item.archived_at || (item.kind !== "person" && item.kind !== "organization"))
    throw new AppError("INVALID_INPUT", "ce contact n'existe pas (ou plus) dans les Contacts");
  return id;
}

/**
 * Tient le lien « Concerne » entre le bien et les contacts de ses baux : la
 * fiche du contact montre ainsi le bien. Le lien part quand plus aucun bail du
 * bien ne nomme ce contact.
 */
async function syncCounterpartLink(db: Queryable, propertyId: string, contactId: string | null, actor: Actor): Promise<void> {
  if (!contactId) return;
  const still = (
    await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM property_leases WHERE property_id = $1 AND counterpart_item_id = $2`, [
      propertyId,
      contactId,
    ])
  ).rows[0]!.n;
  if (still > 0) {
    await linkItems(db, { fromItemId: propertyId, toItemId: contactId, relation: "involves" }, actor);
    return;
  }
  const link = (
    await db.query<{ id: string }>(`SELECT id FROM item_links WHERE from_item_id = $1 AND to_item_id = $2 AND relation = 'involves'`, [
      propertyId,
      contactId,
    ])
  ).rows[0];
  if (link) await unlinkItems(db, link.id, actor);
}

async function lockProperty(db: Queryable, id: string): Promise<Property> {
  const row = (await db.query<PropertyRow>(`${SELECT_PROPERTY} WHERE i.archived_at IS NULL AND p.item_id = $1 FOR UPDATE OF p`, [id]))
    .rows[0];
  if (!row) throw new AppError("NOT_FOUND", "bien introuvable");
  return toProperty(row);
}

function checkLeaseDates(startsOn: string, endsOn: string | null, endedOn: string | null): void {
  if (endsOn && endsOn < startsOn) throw new AppError("INVALID_INPUT", "le terme du bail est avant son début");
  if (endedOn && endedOn < startsOn) throw new AppError("INVALID_INPUT", "le départ est avant le début du bail");
}

export async function createLease(
  db: Queryable,
  propertyId: string,
  input: z.input<typeof leaseInputSchema>,
  actor: Actor,
): Promise<string> {
  const data = leaseInputSchema.parse(input);
  checkLeaseDates(data.startsOn, data.endsOn ?? null, data.endedOn ?? null);
  return withTransaction(db, async (client) => {
    const property = await lockProperty(client, propertyId);
    const contactId = await checkCounterpart(client, data.counterpartId);
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO property_leases (property_id, kind, counterpart_item_id, counterpart_name, starts_on, ends_on, ended_on, rent_cents,
                                      charges_cents, charges_kind, deposit_cents, deposit_kind, payment_day, notice_months, registered_on,
                                      inventory_on, notes, signed_on, base_rent_cents, base_index, last_indexed_on)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21) RETURNING id`,
        [
          propertyId,
          data.kind,
          contactId,
          data.counterpartName,
          data.startsOn,
          data.endsOn ?? null,
          data.endedOn ?? null,
          cents(data.rent),
          cents(data.charges),
          data.chargesKind,
          cents(data.deposit),
          data.depositKind ?? null,
          data.paymentDay ?? null,
          data.noticeMonths ?? null,
          data.registeredOn ?? null,
          data.inventoryOn ?? null,
          data.notes,
          data.signedOn ?? null,
          cents(data.baseRent),
          data.baseIndex ?? null,
          data.lastIndexedOn ?? null,
        ],
      )
    ).rows[0]!.id;
    await syncCounterpartLink(client, propertyId, contactId, actor);
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: propertyId,
      payload: { part: "lease", action: "created", kind: property.kind },
    });
    return id;
  });
}

type StoredLease = {
  property_id: string;
  counterpart_item_id: string | null;
  starts_on: string;
  ends_on: string | null;
  ended_on: string | null;
};

async function lockLease(db: Queryable, id: string): Promise<StoredLease> {
  const row = (
    await db.query<StoredLease>(
      `SELECT l.property_id, l.counterpart_item_id, l.starts_on::text, l.ends_on::text, l.ended_on::text
         FROM property_leases l JOIN items i ON i.id = l.property_id AND i.archived_at IS NULL
        WHERE l.id = $1 FOR UPDATE OF l`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "bail introuvable");
  return row;
}

export async function updateLease(db: Queryable, id: string, patch: z.input<typeof leasePatchSchema>, actor: Actor): Promise<void> {
  const data = leasePatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const stored = await lockLease(client, id);
    const property = await lockProperty(client, stored.property_id);
    const startsOn = data.startsOn ?? stored.starts_on;
    const endsOn = data.endsOn !== undefined ? (data.endsOn ?? null) : stored.ends_on;
    const endedOn = data.endedOn !== undefined ? (data.endedOn ?? null) : stored.ended_on;
    checkLeaseDates(startsOn, endsOn, endedOn);
    const contactId = data.counterpartId !== undefined ? await checkCounterpart(client, data.counterpartId) : stored.counterpart_item_id;
    // Chaque colonne garde sa valeur quand le champ est absent : `$n::boolean` dit si le champ a été envoyé.
    const set = <K extends keyof typeof data>(key: K) => data[key] !== undefined;
    await client.query(
      `UPDATE property_leases SET
          kind = CASE WHEN $2::boolean THEN $3 ELSE kind END,
          counterpart_item_id = $4,
          counterpart_name = CASE WHEN $5::boolean THEN $6 ELSE counterpart_name END,
          starts_on = $7, ends_on = $8, ended_on = $9,
          rent_cents = CASE WHEN $10::boolean THEN $11::bigint ELSE rent_cents END,
          charges_cents = CASE WHEN $12::boolean THEN $13::bigint ELSE charges_cents END,
          charges_kind = CASE WHEN $14::boolean THEN $15 ELSE charges_kind END,
          deposit_cents = CASE WHEN $16::boolean THEN $17::bigint ELSE deposit_cents END,
          deposit_kind = CASE WHEN $18::boolean THEN $19 ELSE deposit_kind END,
          payment_day = CASE WHEN $20::boolean THEN $21::smallint ELSE payment_day END,
          notice_months = CASE WHEN $22::boolean THEN $23::smallint ELSE notice_months END,
          registered_on = CASE WHEN $24::boolean THEN $25::date ELSE registered_on END,
          inventory_on = CASE WHEN $26::boolean THEN $27::date ELSE inventory_on END,
          notes = CASE WHEN $28::boolean THEN $29 ELSE notes END,
          signed_on = CASE WHEN $30::boolean THEN $31::date ELSE signed_on END,
          base_rent_cents = CASE WHEN $32::boolean THEN $33::bigint ELSE base_rent_cents END,
          base_index = CASE WHEN $34::boolean THEN $35::numeric ELSE base_index END,
          last_indexed_on = CASE WHEN $36::boolean THEN $37::date ELSE last_indexed_on END
        WHERE id = $1`,
      [
        id,
        set("kind"),
        data.kind ?? null,
        contactId,
        set("counterpartName"),
        data.counterpartName ?? null,
        startsOn,
        endsOn,
        endedOn,
        set("rent"),
        cents(data.rent),
        set("charges"),
        cents(data.charges),
        set("chargesKind"),
        data.chargesKind ?? null,
        set("deposit"),
        cents(data.deposit),
        set("depositKind"),
        data.depositKind ?? null,
        set("paymentDay"),
        data.paymentDay ?? null,
        set("noticeMonths"),
        data.noticeMonths ?? null,
        set("registeredOn"),
        data.registeredOn ?? null,
        set("inventoryOn"),
        data.inventoryOn ?? null,
        set("notes"),
        data.notes ?? null,
        set("signedOn"),
        data.signedOn ?? null,
        set("baseRent"),
        cents(data.baseRent),
        set("baseIndex"),
        data.baseIndex ?? null,
        set("lastIndexedOn"),
        data.lastIndexedOn ?? null,
      ],
    );
    if (contactId !== stored.counterpart_item_id) {
      await syncCounterpartLink(client, stored.property_id, stored.counterpart_item_id, actor);
      await syncCounterpartLink(client, stored.property_id, contactId, actor);
    }
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: stored.property_id,
      payload: { part: "lease", action: "updated", kind: property.kind },
    });
  });
}

export async function removeLease(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const stored = await lockLease(client, id);
    const property = await lockProperty(client, stored.property_id);
    await client.query(`DELETE FROM property_leases WHERE id = $1`, [id]);
    await syncCounterpartLink(client, stored.property_id, stored.counterpart_item_id, actor);
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: stored.property_id,
      payload: { part: "lease", action: "removed", kind: property.kind },
    });
  });
}

// ── Charges récurrentes ────────────────────────────────────────────────────

const chargeShape = z.object({
  label: z.string().trim().min(1, "nom requis").max(120),
  category: z.enum(CHARGE_CATEGORY_IDS).default("autre"),
  amount: euros,
  period: z.enum(PERIOD_IDS).default("an"),
  recoverable: z.boolean().default(false),
  startsOn: localDaySchema.nullish(),
  endsOn: localDaySchema.nullish(),
});
export const chargeInputSchema = chargeShape;
export const chargePatchSchema = patchOf(chargeShape);

type ChargeRow = {
  id: string;
  property_id: string;
  label: string;
  category: ChargeCategory;
  amount_cents: string;
  period: Period;
  recoverable: boolean;
  starts_on: string | null;
  ends_on: string | null;
};

const SELECT_CHARGE = `SELECT c.id, c.property_id, c.label, c.category, c.amount_cents, c.period, c.recoverable, c.starts_on::text, c.ends_on::text
  FROM property_charges c JOIN items pi ON pi.id = c.property_id AND pi.archived_at IS NULL`;

const toCharge = (r: ChargeRow): Charge => ({
  id: r.id,
  propertyId: r.property_id,
  label: r.label,
  category: r.category,
  amountCents: Number(r.amount_cents),
  period: r.period,
  recoverable: r.recoverable,
  startsOn: r.starts_on,
  endsOn: r.ends_on,
});

/** Les charges d'un bien (ou de tous), la plus lourde sur l'année d'abord. */
export async function listCharges(db: Queryable, propertyId?: string): Promise<Charge[]> {
  return (
    await db.query<ChargeRow>(
      `${SELECT_CHARGE} WHERE ($1::uuid IS NULL OR c.property_id = $1)
        ORDER BY c.amount_cents * CASE c.period WHEN 'mois' THEN 12 WHEN 'trimestre' THEN 4 ELSE 1 END DESC, c.label`,
      [propertyId ?? null],
    )
  ).rows.map(toCharge);
}

function checkChargeDates(startsOn: string | null, endsOn: string | null): void {
  if (startsOn && endsOn && endsOn < startsOn) throw new AppError("INVALID_INPUT", "la fin de la charge est avant son début");
}

export async function createCharge(
  db: Queryable,
  propertyId: string,
  input: z.input<typeof chargeInputSchema>,
  actor: Actor,
): Promise<string> {
  const data = chargeInputSchema.parse(input);
  checkChargeDates(data.startsOn ?? null, data.endsOn ?? null);
  return withTransaction(db, async (client) => {
    const property = await lockProperty(client, propertyId);
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO property_charges (property_id, label, category, amount_cents, period, recoverable, starts_on, ends_on)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [
          propertyId,
          data.label,
          data.category,
          cents(data.amount),
          data.period,
          data.recoverable,
          data.startsOn ?? null,
          data.endsOn ?? null,
        ],
      )
    ).rows[0]!.id;
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: propertyId,
      payload: { part: "charge", action: "created", kind: property.kind },
    });
    return id;
  });
}

async function lockCharge(db: Queryable, id: string): Promise<{ property_id: string; starts_on: string | null; ends_on: string | null }> {
  const row = (
    await db.query<{ property_id: string; starts_on: string | null; ends_on: string | null }>(
      `SELECT c.property_id, c.starts_on::text, c.ends_on::text
         FROM property_charges c JOIN items i ON i.id = c.property_id AND i.archived_at IS NULL
        WHERE c.id = $1 FOR UPDATE OF c`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "charge introuvable");
  return row;
}

export async function updateCharge(db: Queryable, id: string, patch: z.input<typeof chargePatchSchema>, actor: Actor): Promise<void> {
  const data = chargePatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const stored = await lockCharge(client, id);
    const property = await lockProperty(client, stored.property_id);
    const startsOn = data.startsOn !== undefined ? (data.startsOn ?? null) : stored.starts_on;
    const endsOn = data.endsOn !== undefined ? (data.endsOn ?? null) : stored.ends_on;
    checkChargeDates(startsOn, endsOn);
    await client.query(
      `UPDATE property_charges SET label = coalesce($2, label), category = coalesce($3, category),
              amount_cents = coalesce($4::bigint, amount_cents), period = coalesce($5, period), recoverable = coalesce($6, recoverable),
              starts_on = $7, ends_on = $8
        WHERE id = $1`,
      [id, data.label ?? null, data.category ?? null, cents(data.amount), data.period ?? null, data.recoverable ?? null, startsOn, endsOn],
    );
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: stored.property_id,
      payload: { part: "charge", action: "updated", kind: property.kind },
    });
  });
}

export async function removeCharge(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const stored = await lockCharge(client, id);
    const property = await lockProperty(client, stored.property_id);
    await client.query(`DELETE FROM property_charges WHERE id = $1`, [id]);
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: stored.property_id,
      payload: { part: "charge", action: "removed", kind: property.kind },
    });
  });
}

// ── Prêts (ADR 0069) ───────────────────────────────────────────────────────

export type Loan = {
  id: string;
  propertyId: string;
  label: string;
  principalCents: number;
  ratePct: number;
  months: number;
  firstPaymentOn: string | null;
};

const loanShape = z.object({
  label: z.string().trim().min(1).max(120).default("Prêt"),
  principal: z.number().positive().max(1_000_000_000),
  /** Taux annuel en pour cent. */
  ratePct: z.number().min(0).max(30),
  months: z.number().int().min(1).max(600),
  firstPaymentOn: localDaySchema.nullish(),
});
export const loanInputSchema = loanShape;
export const loanPatchSchema = patchOf(loanShape);

type LoanRow = {
  id: string;
  property_id: string;
  label: string;
  principal_cents: string;
  rate_pct: string;
  months: number;
  first_payment_on: string | null;
};

const SELECT_LOAN = `SELECT o.id, o.property_id, o.label, o.principal_cents, o.rate_pct::text, o.months, o.first_payment_on::text
  FROM property_loans o JOIN items pi ON pi.id = o.property_id AND pi.archived_at IS NULL`;

const toLoan = (r: LoanRow): Loan => ({
  id: r.id,
  propertyId: r.property_id,
  label: r.label,
  principalCents: Number(r.principal_cents),
  ratePct: Number(r.rate_pct),
  months: r.months,
  firstPaymentOn: r.first_payment_on,
});

/** Les prêts d'un bien (ou de tous), le plus gros d'abord. */
export async function listLoans(db: Queryable, propertyId?: string): Promise<Loan[]> {
  return (
    await db.query<LoanRow>(`${SELECT_LOAN} WHERE ($1::uuid IS NULL OR o.property_id = $1) ORDER BY o.principal_cents DESC, o.created_at`, [
      propertyId ?? null,
    ])
  ).rows.map(toLoan);
}

export async function createLoan(db: Queryable, propertyId: string, input: z.input<typeof loanInputSchema>, actor: Actor): Promise<string> {
  const data = loanInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const property = await lockProperty(client, propertyId);
    if (property.role !== "owner") throw new AppError("INVALID_INPUT", "un prêt se note sur un bien dont tu es propriétaire");
    const id = (
      await client.query<{ id: string }>(
        `INSERT INTO property_loans (property_id, label, principal_cents, rate_pct, months, first_payment_on)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [propertyId, data.label, cents(data.principal), data.ratePct, data.months, data.firstPaymentOn ?? null],
      )
    ).rows[0]!.id;
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: propertyId,
      payload: { part: "loan", action: "created", kind: property.kind },
    });
    return id;
  });
}

async function lockLoan(db: Queryable, id: string): Promise<{ property_id: string; first_payment_on: string | null }> {
  const row = (
    await db.query<{ property_id: string; first_payment_on: string | null }>(
      `SELECT o.property_id, o.first_payment_on::text
         FROM property_loans o JOIN items i ON i.id = o.property_id AND i.archived_at IS NULL
        WHERE o.id = $1 FOR UPDATE OF o`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "prêt introuvable");
  return row;
}

export async function updateLoan(db: Queryable, id: string, patch: z.input<typeof loanPatchSchema>, actor: Actor): Promise<void> {
  const data = loanPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const stored = await lockLoan(client, id);
    const property = await lockProperty(client, stored.property_id);
    await client.query(
      `UPDATE property_loans SET label = coalesce($2, label), principal_cents = coalesce($3::bigint, principal_cents),
              rate_pct = coalesce($4::numeric, rate_pct), months = coalesce($5::smallint, months), first_payment_on = $6
        WHERE id = $1`,
      [
        id,
        data.label ?? null,
        cents(data.principal),
        data.ratePct ?? null,
        data.months ?? null,
        data.firstPaymentOn !== undefined ? (data.firstPaymentOn ?? null) : stored.first_payment_on,
      ],
    );
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: stored.property_id,
      payload: { part: "loan", action: "updated", kind: property.kind },
    });
  });
}

export async function removeLoan(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const stored = await lockLoan(client, id);
    const property = await lockProperty(client, stored.property_id);
    await client.query(`DELETE FROM property_loans WHERE id = $1`, [id]);
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: stored.property_id,
      payload: { part: "loan", action: "removed", kind: property.kind },
    });
  });
}

// ── Lectures des écrans ────────────────────────────────────────────────────

export type PropertyEntry = {
  property: Property;
  leases: Lease[];
  charges: Charge[];
  loans: Loan[];
  figures: YearFigures;
  cash: CashFigures;
};

/** Tous les biens avec leurs baux, leurs charges, leurs prêts et leur année : quatre lectures, quel que soit le nombre de biens. */
export async function propertyBook(db: Queryable, today = localDate()): Promise<PropertyEntry[]> {
  const [properties, leases, charges, loans] = await Promise.all([listProperties(db), listLeases(db), listCharges(db), listLoans(db)]);
  return properties.map((property) => {
    const own = leases.filter((l) => l.propertyId === property.id);
    const lines = charges.filter((c) => c.propertyId === property.id);
    const debts = loans.filter((l) => l.propertyId === property.id);
    const figures = yearFigures(property, own, lines, today);
    return { property, leases: own, charges: lines, loans: debts, figures, cash: cashFigures(property, figures, debts, today) };
  });
}

export type RealEstateWorth = { properties: number; valueCents: number; outstandingCents: number; equityCents: number };

/**
 * L'immobilier dans le patrimoine net (ADR 0069) : les biens en cours dont Alex
 * est propriétaire, valeur estimée (sinon prix d'achat) moins capital restant
 * dû, à sa part. Un projet ou un ancien bien ne compte pas ; un bien sans
 * valeur ni prix non plus.
 */
export async function realEstateWorth(db: Queryable, today = localDate()): Promise<RealEstateWorth> {
  const [properties, loans] = await Promise.all([listProperties(db), listLoans(db)]);
  const worth: RealEstateWorth = { properties: 0, valueCents: 0, outstandingCents: 0, equityCents: 0 };
  for (const property of properties) {
    const value = property.valueCents ?? property.priceCents;
    if (property.stage !== "actif" || property.role !== "owner" || value === null) continue;
    const debts = loans.filter((l) => l.propertyId === property.id);
    const equity = equityCents(property, debts, today);
    const mine = Math.round((value * property.sharePct) / 100);
    worth.properties += 1;
    worth.valueCents += mine;
    worth.outstandingCents += mine - equity;
    worth.equityCents += equity;
  }
  return worth;
}

export type LinkedDocument = { linkId: string; id: string; title: string; category: string };

/** Documents reliés au bien (bail signé, acte, état des lieux…) : ils restent dans Documents. */
export async function propertyDocuments(db: Queryable, id: string): Promise<LinkedDocument[]> {
  return (
    await db.query<{ link_id: string; id: string; title: string; category: string }>(
      `SELECT l.id AS link_id, i.id, i.title, d.category
         FROM item_links l JOIN items i ON i.id = l.from_item_id JOIN documents d ON d.item_id = i.id
        WHERE l.to_item_id = $1 AND l.relation = 'attached_to' AND i.archived_at IS NULL
        ORDER BY i.created_at DESC`,
      [id],
    )
  ).rows.map((r) => ({ linkId: r.link_id, id: r.id, title: r.title, category: r.category }));
}

/** Documents récents à proposer (contrats, administratif, factures) : ceux déjà reliés au bien sont écartés par l'écran. */
export async function propertyDocumentCandidates(db: Queryable, limit = 40): Promise<{ id: string; title: string; category: string }[]> {
  return (
    await db.query<{ id: string; title: string; category: string }>(
      `SELECT i.id, i.title, d.category FROM documents d JOIN items i ON i.id = d.item_id
        WHERE i.archived_at IS NULL AND d.category IN ('contrat', 'administratif', 'facture', 'garantie', 'autre')
        ORDER BY coalesce(d.document_date, i.created_at::date) DESC LIMIT $1`,
      [limit],
    )
  ).rows;
}

/** Contacts à proposer comme locataire ou bailleur : personnes et organisations, par nom. */
export async function counterpartChoices(db: Queryable): Promise<{ id: string; label: string }[]> {
  return (
    await db.query<{ id: string; title: string; kind: string }>(
      `SELECT id, title, kind FROM items WHERE kind IN ('person', 'organization') AND archived_at IS NULL ORDER BY f_unaccent(lower(title)) LIMIT 3000`,
    )
  ).rows.map((r) => ({ id: r.id, label: r.kind === "organization" ? `${r.title} (organisation)` : r.title }));
}
