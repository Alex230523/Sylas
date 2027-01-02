import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { isProjectContext } from "../../lib/contexts/projects";
import { localDate } from "../../lib/time";
import { matchName, nextBirthday } from "./format";
import { circleNamed, listGroupKey } from "./network-proximity";
import { touchDueDates } from "./touch";
import {
  CARD_FIELDS,
  CHANNELS,
  DIRECTORY_SORTS,
  LIST_COLUMNS,
  MISSING_FIELDS,
  type CardField,
  type DirectorySort,
  type ListColumn,
  type MissingField,
} from "./catalog";
import type { Birthday, LabeledValue } from "./vcard";

/**
 * L'annuaire des contacts (Communication V7, étape 04, C3) : recherche tolérante, filtres combinables, tris
 * stables avec les valeurs inconnues en fin de liste, favoris, réglages d'affichage et listes de contacts.
 *
 * Ce que l'annuaire ne montre jamais : notes privées, idées de cadeaux, coordonnées bancaires, adresse exacte
 * et statistiques de proximité (C3). La ville vient des adresses de la fiche (V7 C9) ; sans adresse, la colonne reste vide, sans
 * ligne vide sur la carte.
 */

export {
  CARD_FIELD_LABELS,
  CARD_FIELDS,
  CHANNELS,
  COLUMN_LABELS,
  DIRECTORY_SORTS,
  LIST_COLUMNS,
  MISSING_FIELDS,
  MISSING_LABELS,
  SORT_LABELS,
  type CardField,
  type Channel,
  type DirectorySort,
  type ListColumn,
  type MissingField,
} from "./catalog";

const list = <T extends z.ZodType>(item: T) =>
  z.preprocess((v) => (v === undefined || v === "" ? [] : Array.isArray(v) ? v : String(v).split(",")), z.array(item).max(50));

export const directoryInput = z.object({
  q: z.string().trim().max(100).optional(),
  favorites: z.boolean().optional(),
  important: z.boolean().optional(),
  tag: z.string().trim().max(40).optional(),
  projects: list(z.string().min(1).max(60)).default([]),
  organizations: list(z.uuid()).default([]),
  channels: list(z.enum(CHANNELS)).default([]),
  missing: list(z.enum(MISSING_FIELDS)).default([]),
  listId: z.uuid().optional(),
  /** Vues reprises de la liste d'avant : à relancer, anniversaires proches, sans nouvelles. */
  dueForContact: z.boolean().optional(),
  birthdayWithinDays: z.number().int().min(0).max(366).optional(),
  noNewsSinceDays: z.number().int().min(1).max(3650).optional(),
  ids: list(z.uuid()).optional(),
  sort: z.enum(DIRECTORY_SORTS).optional(),
  /** Pagination stable : les N premiers du même ordre, sans doublon quand on en demande plus. */
  limit: z.number().int().min(1).max(5000).default(60),
});
export type DirectoryInput = z.input<typeof directoryInput>;

export type DirectoryProject = { id: string; label: string; color: string | null };
export type DirectoryEntry = {
  id: string;
  displayName: string;
  /** Le surnom principal, propre à SYLAS. */
  nickname: string | null;
  givenName: string | null;
  familyName: string | null;
  jobTitle: string | null;
  organization: string | null;
  organizationId: string | null;
  tags: string[];
  emails: LabeledValue[];
  phones: LabeledValue[];
  primaryContact: { kind: "mail" | "phone"; value: string } | null;
  favorite: boolean;
  important: boolean;
  projects: DirectoryProject[];
  relation: string | null;
  city: string | null;
  lastExchangeAt: Date | null;
  lastMetAt: Date | null;
  nextMeetingAt: Date | null;
  createdAt: Date;
  /** Adresse de sa photo, si elle en a une. */
  photo: string | null;
  birthday: Birthday | null;
  nextBirthday: { date: string; inDays: number; age: number | null } | null;
  contactDueOn: string | null;
};

type Row = {
  id: string;
  addresses: PostalAddress[];
  title: string;
  given_name: string | null;
  family_name: string | null;
  job_title: string | null;
  organization: string | null;
  organization_id: string | null;
  nickname: string | null;
  tags: string[];
  emails: LabeledValue[];
  phones: LabeledValue[];
  favorite_at: Date | null;
  important: boolean;
  keep_in_touch_days: number | null;
  last_interaction_at: Date | null;
  created_at: Date;
  birthday_month: number | null;
  birthday_day: number | null;
  birth_year: number | null;
  projects: (DirectoryProject & { parent_id: string | null })[];
  relation: string | null;
  last_met_at: Date | null;
  next_meeting_at: Date | null;
  identity_platforms: string[];
  organization_ids: string[];
};

/** Mots d'une recherche, sans accents ni casse ; un mot fait de chiffres cherche aussi dans les téléphones. */
export function searchTokens(q: string | undefined): { text: string; digits: string | null }[] {
  if (!q) return [];
  // Un numéro écrit avec des espaces (« 0470 12 34 56 ») reste un seul mot : on cherche le numéro, pas « 12 ».
  if (/^[\d\s+().\/-]+$/.test(q) && q.replace(/\D/g, "").length >= 4) {
    const digits = q.replace(/\D/g, "");
    return [{ text: digits, digits: digits.length >= 8 ? digits.slice(-8) : digits.replace(/^0+/, "") }];
  }
  return matchName(q)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8)
    .map((text) => {
      const digits = text.replace(/\D/g, "");
      // +32 470…, 0032 470…, 0470… : on compare les 8 derniers chiffres, communs à toutes les écritures.
      const core = digits.length >= 8 ? digits.slice(-8) : digits.replace(/^0+/, "");
      return { text, digits: digits.length >= 4 && digits.length >= text.replace(/[\s+().-]/g, "").length - 1 ? core : null };
    });
}

const tokenLike = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Personnes de l'annuaire, déjà triées et coupées à `limit` ; `total` compte les personnes distinctes trouvées.
 * Les favoris passent devant, dans l'ordre choisi (demande d'Alex du 2 janvier 2027) : ils ne sont ni dédoublés ni
 * comptés deux fois.
 */
export async function searchDirectory(
  db: Queryable,
  input: DirectoryInput = {},
  now = new Date(),
): Promise<{ people: DirectoryEntry[]; total: number; sort: DirectorySort }> {
  const f = directoryInput.parse(input);
  const sort = f.sort ?? (await getDirectorySettings(db)).sort;
  const tokens = searchTokens(f.q);
  const params: unknown[] = [now];
  const where: string[] = ["i.archived_at IS NULL"];
  const add = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  for (const token of tokens) {
    const like = add(tokenLike(token.text));
    const digits = token.digits ? add(`%${token.digits}%`) : null;
    where.push(`(f_unaccent(lower(i.title)) LIKE ${like}
      OR f_unaccent(lower(coalesce(p.organization, ''))) LIKE ${like}
      OR f_unaccent(lower(coalesce(p.job_title, ''))) LIKE ${like}
      OR EXISTS (SELECT 1 FROM crm_emails e WHERE e.person_item_id = p.item_id AND e.email LIKE ${like})
      OR EXISTS (SELECT 1 FROM crm_person_facts nf WHERE nf.person_item_id = p.item_id AND nf.field = 'nickname'
                 AND f_unaccent(lower(nf.value)) LIKE ${like})
      OR EXISTS (SELECT 1 FROM crm_identities ci WHERE ci.person_item_id = p.item_id AND ci.validation = 'validated'
                 AND f_unaccent(lower(ci.value)) LIKE ${like})
      ${digits ? `OR EXISTS (SELECT 1 FROM jsonb_array_elements(p.phones) ph WHERE regexp_replace(ph->>'value', '\\D', '', 'g') LIKE ${digits})` : ""})`);
  }
  if (f.favorites) where.push("p.favorite_at IS NOT NULL");
  if (f.important) where.push("p.important");
  if (f.tag) where.push(`${add(f.tag.toLowerCase())} = ANY(p.tags)`);
  if (f.ids) where.push(`p.item_id = ANY(${add(f.ids)}::uuid[])`);
  if (f.noNewsSinceDays)
    where.push(
      `(p.last_interaction_at IS NULL OR p.last_interaction_at < $1::timestamptz - make_interval(days => ${add(f.noNewsSinceDays)}))`,
    );
  if (f.listId) where.push(await listCondition(db, f.listId, add));

  const rows = (
    await db.query<Row>(
      `WITH base AS (
         SELECT p.item_id AS id, i.title, p.given_name, p.family_name, p.job_title, p.organization, p.tags, p.emails, p.phones,
                p.addresses, p.favorite_at, p.important, p.keep_in_touch_days, p.last_interaction_at, i.created_at,
                p.birthday_month, p.birthday_day, p.birth_year, i.context_id
           FROM crm_people p JOIN items i ON i.id = p.item_id
          WHERE ${where.join(" AND ")}
       )
       SELECT b.*,
              (SELECT l.to_item_id FROM item_links l WHERE l.from_item_id = b.id AND l.relation = 'member_of'
                ORDER BY l.created_at LIMIT 1) AS organization_id,
              (SELECT nf.value FROM crm_person_facts nf WHERE nf.person_item_id = b.id AND nf.field = 'nickname'
                ORDER BY nf.is_primary DESC, nf.created_at, nf.id LIMIT 1) AS nickname,
              coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'color', c.color, 'parent_id', c.parent_id) ORDER BY c.position, c.label)
                 FROM contexts c
                WHERE c.archived_at IS NULL AND (c.id = b.context_id OR c.id IN (
                      SELECT r.context_id FROM crm_person_roles r
                       WHERE r.person_item_id = b.id AND r.validation = 'validated'
                         AND (r.ended_on IS NULL OR r.ended_on >= $1::timestamptz::date)))), '[]'::jsonb) AS projects,
              (SELECT t.label FROM crm_person_roles r JOIN crm_relation_types t ON t.id = r.type_id
                WHERE r.person_item_id = b.id AND r.validation = 'validated' AND (r.ended_on IS NULL OR r.ended_on >= $1::timestamptz::date)
                ORDER BY r.created_at LIMIT 1) AS relation,
              -- Dernière rencontre physique confirmée : présence « croisé » à un événement, ou « Je l'ai croisé » (C6).
              greatest((SELECT max(cp.occurrence_start) FROM calendar_participants cp
                         WHERE cp.person_item_id = b.id AND cp.met = 'met' AND cp.occurrence_start <= $1),
                       (SELECT max(x.occurred_at) FROM crm_encounters x JOIN crm_encounter_people xp ON xp.encounter_id = x.id
                         WHERE xp.person_id = b.id AND x.occurred_at <= $1)) AS last_met_at,
              (SELECT min(o.starts_at) FROM calendar_occurrences o JOIN calendar_events e ON e.item_id = o.event_item_id
                 JOIN items ei ON ei.id = e.item_id
                WHERE o.starts_at >= $1 AND ei.archived_at IS NULL AND e.status <> 'cancelled'
                  AND (EXISTS (SELECT 1 FROM item_links l WHERE (l.from_item_id = ei.id AND l.to_item_id = b.id)
                                                            OR (l.to_item_id = ei.id AND l.from_item_id = b.id))
                       OR EXISTS (SELECT 1 FROM calendar_participants cp WHERE cp.event_item_id = e.item_id AND cp.person_item_id = b.id
                                    AND cp.occurrence_start = o.starts_at AND cp.presence <> 'absent'))) AS next_meeting_at,
              coalesce((SELECT array_agg(DISTINCT ci.platform) FROM crm_identities ci
                 WHERE ci.person_item_id = b.id AND ci.validation = 'validated'), '{}') AS identity_platforms,
              coalesce((SELECT array_agg(DISTINCT x.org) FROM (
                 SELECT l.to_item_id AS org FROM item_links l WHERE l.from_item_id = b.id AND l.relation = 'member_of'
                 UNION SELECT a.organization_item_id FROM crm_affiliations a
                  WHERE a.person_item_id = b.id AND a.status = 'current' AND a.validation = 'validated') x), '{}') AS organization_ids
         FROM base b
        LIMIT 5000`,
      params,
    )
  ).rows;

  const today = localDate(now);
  const due = await touchDueDates(db, now);
  let people = rows.map((r) => toEntry(r, today, due.get(r.id) ?? null));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const has = (id: string) => byId.get(id)!;
  if (f.projects.length) people = people.filter((p) => p.projects.some((x) => f.projects.includes(x.id)));
  if (f.organizations.length) people = people.filter((p) => has(p.id).organization_ids.some((o) => f.organizations.includes(o)));
  if (f.channels.length)
    people = people.filter((p) =>
      f.channels.some((c) =>
        c === "mail" ? p.emails.length > 0 : c === "phone" ? p.phones.length > 0 : has(p.id).identity_platforms.includes(c),
      ),
    );
  for (const m of f.missing) people = people.filter((p) => isMissing(p, m));
  if (f.dueForContact) people = people.filter((p) => p.contactDueOn !== null && p.contactDueOn <= today);
  if (f.birthdayWithinDays !== undefined) people = people.filter((p) => p.nextBirthday && p.nextBirthday.inDays <= f.birthdayWithinDays!);
  people.sort(comparator(sort));
  const shown = people.slice(0, f.limit);
  const photos = await photosOf(
    db,
    shown.map((p) => p.id),
  );
  return { people: shown.map((p) => ({ ...p, photo: photos.get(p.id) ?? null })), total: people.length, sort };
}

function isMissing(p: DirectoryEntry, field: MissingField): boolean {
  if (field === "email") return p.emails.length === 0;
  if (field === "phone") return p.phones.length === 0;
  if (field === "organization") return !p.organization;
  if (field === "birthday") return !p.birthday;
  return p.projects.length === 0;
}

function cityOf(addresses: readonly PostalAddress[]): string | null {
  const rank = (a: PostalAddress) => ({ perso: 0, travail: 1, autre: 2 })[addressKind(a.label)];
  return [...addresses].filter((a) => a.city).sort((a, b) => rank(a) - rank(b))[0]?.city ?? null;
}

function toEntry(r: Row, today: string, dueOn: string | null): DirectoryEntry {
  const birthday = r.birthday_month && r.birthday_day ? { month: r.birthday_month, day: r.birthday_day, year: r.birth_year } : null;
  const email = r.emails[0]?.value;
  const phone = r.phones[0]?.value;
  return {
    id: r.id,
    displayName: r.title,
    nickname: r.nickname,
    givenName: r.given_name,
    familyName: r.family_name,
    jobTitle: r.job_title,
    organization: r.organization,
    organizationId: r.organization_id,
    tags: r.tags,
    emails: r.emails,
    phones: r.phones,
    primaryContact: email ? { kind: "mail", value: email } : phone ? { kind: "phone", value: phone } : null,
    favorite: r.favorite_at !== null,
    important: r.important,
    // Seuls les projets réels comptent : Couple, Famille, Amis, Foyer et Vacances sont des catégories (règle V7).
    projects: r.projects.filter(isProjectContext).map(({ id, label, color }) => ({ id, label, color })),
    relation: r.relation,
    // V7 C9 : la ville du domicile, sinon celle du travail, sinon la première adresse qui en dit une.
    city: cityOf(r.addresses ?? []),
    lastExchangeAt: r.last_interaction_at,
    lastMetAt: r.last_met_at,
    nextMeetingAt: r.next_meeting_at,
    createdAt: r.created_at,
    photo: null,
    birthday,
    nextBirthday: birthday ? nextBirthday(birthday, today) : null,
    contactDueOn: dueOn,
  };
}

const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

/**
 * Tri stable : la clé choisie, valeurs inconnues en fin de liste, puis le nom affiché et l'identifiant pour
 * départager — deux pages successives ne se recouvrent jamais.
 */
export function comparator(sort: DirectorySort): (a: DirectoryEntry, b: DirectoryEntry) => number {
  const byName = (a: DirectoryEntry, b: DirectoryEntry) => collator.compare(a.displayName, b.displayName) || a.id.localeCompare(b.id);
  const last = (a: DirectoryEntry) => a.familyName || a.displayName.split(/\s+/).at(-1) || a.displayName;
  const first = (a: DirectoryEntry) => a.givenName || a.displayName.split(/\s+/)[0] || a.displayName;
  const unknownLast =
    <T>(key: (e: DirectoryEntry) => T | null, compare: (x: T, y: T) => number) =>
    (a: DirectoryEntry, b: DirectoryEntry) => {
      const [x, y] = [key(a), key(b)];
      if (x === null && y === null) return byName(a, b);
      if (x === null) return 1;
      if (y === null) return -1;
      return compare(x, y) || byName(a, b);
    };
  const desc = (x: Date, y: Date) => y.getTime() - x.getTime();
  const ordered = keyComparator();
  // Une étoile met la personne devant, quel que soit le tri ; entre favoris, le tri choisi décide.
  return (a, b) => Number(b.favorite) - Number(a.favorite) || ordered(a, b);

  function keyComparator(): (a: DirectoryEntry, b: DirectoryEntry) => number {
    switch (sort) {
      case "first_name":
        return (a, b) => collator.compare(first(a), first(b)) || byName(a, b);
      case "last_exchange":
        return unknownLast((e) => e.lastExchangeAt, desc);
      case "last_met":
        return unknownLast((e) => e.lastMetAt, desc);
      case "recent":
        return unknownLast((e) => e.createdAt, desc);
      case "birthday":
        return unknownLast(
          (e) => e.nextBirthday?.inDays ?? null,
          (x, y) => x - y,
        );
      default:
        return (a, b) => collator.compare(last(a), last(b)) || byName(a, b);
    }
  }
}

// ── Favoris ────────────────────────────────────────────────────────────────────────────────────

export const favoriteInput = z.strictObject({ id: z.uuid(), value: z.boolean() });

export async function setFavorite(db: Queryable, input: z.input<typeof favoriteInput>, actor: Actor) {
  const { id, value } = favoriteInput.parse(input);
  return withTransaction(db, async (client) => {
    const updated = await client.query(
      `UPDATE crm_people SET favorite_at = CASE WHEN $2 THEN coalesce(favorite_at, now()) ELSE NULL END WHERE item_id = $1`,
      [id, value],
    );
    if (!updated.rowCount) throw new AppError("NOT_FOUND", "personne introuvable");
    await emitEvent(client, { type: "crm.directory_changed", actor, payload: { what: "favorite" } });
    return { id, favorite: value };
  });
}

export const favoritesInput = z.strictObject({ ids: z.array(z.uuid()).min(1).max(500), value: z.boolean() });

/** L'étoile pour plusieurs personnes à la fois (sélection de l'annuaire). */
export async function setFavorites(db: Queryable, input: z.input<typeof favoritesInput>, actor: Actor) {
  const { ids, value } = favoritesInput.parse(input);
  return withTransaction(db, async (client) => {
    const updated = await client.query(
      `UPDATE crm_people p SET favorite_at = CASE WHEN $2 THEN coalesce(p.favorite_at, now()) ELSE NULL END
         FROM items i WHERE i.id = p.item_id AND i.archived_at IS NULL AND p.item_id = ANY($1::uuid[])
          AND (p.favorite_at IS NOT NULL) <> $2`,
      [ids, value],
    );
    if (updated.rowCount) await emitEvent(client, { type: "crm.directory_changed", actor, payload: { what: "favorite" } });
    return { changed: updated.rowCount ?? 0 };
  });
}

/** La bande des favoris : épinglés dans l'ordre où ils l'ont été. */
export async function listFavorites(db: Queryable): Promise<{ id: string; displayName: string; photo: string | null }[]> {
  const rows = await db.query<{ id: string; title: string }>(
    `SELECT p.item_id AS id, i.title FROM crm_people p JOIN items i ON i.id = p.item_id
      WHERE p.favorite_at IS NOT NULL AND i.archived_at IS NULL ORDER BY p.favorite_at, i.title LIMIT 60`,
  );
  const photos = await photosOf(
    db,
    rows.rows.map((r) => r.id),
  );
  return rows.rows.map((r) => ({ id: r.id, displayName: r.title, photo: photos.get(r.id) ?? null }));
}

// ── Réglages de l'annuaire ─────────────────────────────────────────────────────────────────────

export { DEFAULT_DIRECTORY_SETTINGS, type DirectorySettings } from "./catalog";
import { DEFAULT_DIRECTORY_SETTINGS, type DirectorySettings } from "./catalog";
import { addressKind } from "./geography";
import { photosOf } from "./photos";
import type { PostalAddress } from "./vcard";

export async function getDirectorySettings(db: Queryable): Promise<DirectorySettings> {
  const row = (
    await db.query<{ layout: "grid" | "list"; sort: DirectorySort; list_columns: string[]; card_fields: string[] }>(
      "SELECT layout, sort, list_columns, card_fields FROM crm_directory_settings",
    )
  ).rows[0];
  if (!row) return DEFAULT_DIRECTORY_SETTINGS;
  return {
    layout: row.layout,
    sort: row.sort,
    // Une valeur inconnue (réglage d'une version future) est ignorée plutôt que de casser l'écran.
    listColumns: row.list_columns.filter((c): c is ListColumn => (LIST_COLUMNS as readonly string[]).includes(c)),
    cardFields: row.card_fields.filter((c): c is CardField => (CARD_FIELDS as readonly string[]).includes(c)),
  };
}

const unique = <T>(values: T[]) => [...new Set(values)];
export const directorySettingsInput = z.strictObject({
  layout: z.enum(["grid", "list"]).optional(),
  sort: z.enum(DIRECTORY_SORTS).optional(),
  listColumns: z.array(z.enum(LIST_COLUMNS)).max(LIST_COLUMNS.length).transform(unique).optional(),
  cardFields: z.array(z.enum(CARD_FIELDS)).max(CARD_FIELDS.length).transform(unique).optional(),
  reset: z.enum(["cards", "columns", "all"]).optional(),
});

export async function updateDirectorySettings(db: Queryable, input: z.input<typeof directorySettingsInput>, actor: Actor) {
  const { reset, ...data } = directorySettingsInput.parse(input);
  return withTransaction(db, async (client) => {
    const current = await getDirectorySettings(client);
    const next: DirectorySettings = reset === "all" ? { ...DEFAULT_DIRECTORY_SETTINGS } : { ...current, ...data };
    if (reset === "cards") next.cardFields = DEFAULT_DIRECTORY_SETTINGS.cardFields;
    if (reset === "columns") next.listColumns = DEFAULT_DIRECTORY_SETTINGS.listColumns;
    await client.query(
      `INSERT INTO crm_directory_settings (id, layout, sort, list_columns, card_fields) VALUES (true, $1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET layout = $1, sort = $2, list_columns = $3, card_fields = $4`,
      [next.layout, next.sort, next.listColumns, next.cardFields],
    );
    await emitEvent(client, { type: "crm.directory_changed", actor, payload: { what: "settings" } });
    return next;
  });
}

// ── Listes de contacts ─────────────────────────────────────────────────────────────────────────

/** Une condition d'une liste dynamique : un critère de l'annuaire et sa valeur, lisibles tels quels. */
export const ruleCondition = z.discriminatedUnion("field", [
  z.strictObject({ field: z.literal("project"), value: z.string().min(1).max(60) }),
  z.strictObject({ field: z.literal("organization"), value: z.uuid() }),
  z.strictObject({ field: z.literal("tag"), value: z.string().trim().min(1).max(40) }),
  z.strictObject({ field: z.literal("channel"), value: z.enum(CHANNELS) }),
  z.strictObject({ field: z.literal("missing"), value: z.enum(MISSING_FIELDS) }),
  z.strictObject({ field: z.literal("favorite"), value: z.literal(true) }),
  z.strictObject({ field: z.literal("important"), value: z.literal(true) }),
]);
export const listRule = z.strictObject({ match: z.enum(["all", "any"]), conditions: z.array(ruleCondition).min(1).max(12) });
export type ListRule = z.infer<typeof listRule>;

export type ContactList = {
  id: string;
  name: string;
  kind: "manual" | "dynamic";
  rule: ListRule | null;
  count: number;
  /** Montrée comme un groupe dans « Mon réseau » (16E). */
  onNetwork: boolean;
};

export async function listContactLists(db: Queryable): Promise<ContactList[]> {
  const rows = (
    await db.query<{ id: string; name: string; kind: "manual" | "dynamic"; rule: ListRule | null; on_network: boolean; members: number }>(
      `SELECT l.id, l.name, l.kind, l.rule, l.on_network,
              (SELECT count(*)::int FROM crm_list_members m JOIN items i ON i.id = m.person_id
                WHERE m.list_id = l.id AND i.archived_at IS NULL) AS members
         FROM crm_lists l ORDER BY lower(l.name)`,
    )
  ).rows;
  const lists: ContactList[] = [];
  for (const r of rows) {
    const count = r.kind === "dynamic" && r.rule ? (await ruleMembers(db, r.rule)).length : r.members;
    lists.push({ id: r.id, name: r.name, kind: r.kind, rule: r.rule, count, onNetwork: r.on_network });
  }
  return lists;
}

/** Les groupes (listes manuelles) d'une personne. */
export async function listsOfPerson(db: Queryable, personId: string): Promise<{ id: string; name: string }[]> {
  const rows = await db.query<{ id: string; name: string }>(
    `SELECT l.id, l.name FROM crm_list_members m JOIN crm_lists l ON l.id = m.list_id
      WHERE m.person_id = $1 AND l.kind = 'manual' ORDER BY lower(l.name)`,
    [personId],
  );
  return rows.rows;
}

/** Les personnes qu'une règle désigne aujourd'hui : chaque condition est un filtre de l'annuaire. */
export async function ruleMembers(db: Queryable, rule: ListRule): Promise<string[]> {
  const sets: Set<string>[] = [];
  for (const c of rule.conditions) {
    const filter: DirectoryInput =
      c.field === "project"
        ? { projects: [c.value] }
        : c.field === "organization"
          ? { organizations: [c.value] }
          : c.field === "tag"
            ? { tag: c.value }
            : c.field === "channel"
              ? { channels: [c.value] }
              : c.field === "missing"
                ? { missing: [c.value] }
                : c.field === "favorite"
                  ? { favorites: true }
                  : { important: true };
    sets.push(new Set((await searchDirectory(db, { ...filter, limit: 5000, sort: "name" })).people.map((p) => p.id)));
  }
  const [head, ...rest] = sets;
  if (!head) return [];
  const result = rule.match === "all" ? [...head].filter((id) => rest.every((s) => s.has(id))) : [...new Set(sets.flatMap((s) => [...s]))];
  return result;
}

async function listCondition(db: Queryable, listId: string, add: (value: unknown) => string): Promise<string> {
  const row = (await db.query<{ kind: string; rule: ListRule | null }>("SELECT kind, rule FROM crm_lists WHERE id = $1", [listId])).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "liste introuvable");
  if (row.kind === "dynamic" && row.rule) return `p.item_id = ANY(${add(await ruleMembers(db, row.rule))}::uuid[])`;
  return `EXISTS (SELECT 1 FROM crm_list_members m WHERE m.list_id = ${add(listId)} AND m.person_id = p.item_id)`;
}

export const createListInput = z.strictObject({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(["manual", "dynamic"]),
  rule: listRule.optional(),
  personIds: z.array(z.uuid()).max(5000).optional(),
  /** La montrer comme un groupe dans « Mon réseau » (liste manuelle seulement). */
  onNetwork: z.boolean().optional(),
});

/** Un groupe de « Mon réseau » est une liste manuelle, et ne porte pas le nom d'un cercle de SYLAS. */
function assertNetworkGroup(name: string, kind: string) {
  if (kind !== "manual") throw new AppError("INVALID_INPUT", "Seule une liste manuelle devient un groupe de Mon réseau.");
  const circle = circleNamed(name);
  if (circle) throw new AppError("CONFLICT", `Le cercle « ${circle} » existe déjà dans Mon réseau : choisis un autre nom.`);
}

export async function createContactList(db: Queryable, input: z.input<typeof createListInput>, actor: Actor) {
  const data = createListInput.parse(input);
  if ((data.kind === "dynamic") !== Boolean(data.rule))
    throw new AppError("INVALID_INPUT", "Une liste dynamique a une règle, une liste manuelle n'en a pas.");
  if (data.onNetwork) assertNetworkGroup(data.name, data.kind);
  return withTransaction(db, async (client) => {
    const exists = await client.query("SELECT 1 FROM crm_lists WHERE lower(btrim(name)) = lower(btrim($1))", [data.name]);
    if (exists.rowCount) throw new AppError("CONFLICT", "Une liste porte déjà ce nom.");
    const id = (
      await client.query<{ id: string }>("INSERT INTO crm_lists (name, kind, rule, on_network) VALUES ($1, $2, $3, $4) RETURNING id", [
        data.name,
        data.kind,
        data.rule ? JSON.stringify(data.rule) : null,
        data.onNetwork ?? false,
      ])
    ).rows[0]!.id;
    if (data.kind === "manual" && data.personIds?.length) await insertMembers(client, id, data.personIds);
    await emitEvent(client, { type: "crm.directory_changed", actor, payload: { what: "list" } });
    return { id };
  });
}

async function insertMembers(db: Queryable, listId: string, personIds: string[]): Promise<number> {
  const added = await db.query(
    `INSERT INTO crm_list_members (list_id, person_id)
     SELECT $1, p.item_id FROM crm_people p WHERE p.item_id = ANY($2::uuid[])
     ON CONFLICT DO NOTHING`,
    [listId, personIds],
  );
  return added.rowCount ?? 0;
}

export const listMembersInput = z.strictObject({
  listId: z.uuid(),
  personIds: z.array(z.uuid()).min(1).max(5000),
  remove: z.boolean().optional(),
});

export async function changeListMembers(db: Queryable, input: z.input<typeof listMembersInput>, actor: Actor) {
  const { listId, personIds, remove } = listMembersInput.parse(input);
  return withTransaction(db, async (client) => {
    const list = (await client.query<{ kind: string }>("SELECT kind FROM crm_lists WHERE id = $1 FOR UPDATE", [listId])).rows[0];
    if (!list) throw new AppError("NOT_FOUND", "liste introuvable");
    if (list.kind !== "manual") throw new AppError("INVALID_INPUT", "Une liste dynamique se règle par sa règle, pas à la main.");
    const changed = remove
      ? ((await client.query("DELETE FROM crm_list_members WHERE list_id = $1 AND person_id = ANY($2::uuid[])", [listId, personIds]))
          .rowCount ?? 0)
      : await insertMembers(client, listId, personIds);
    await emitEvent(client, { type: "crm.directory_changed", actor, payload: { what: "list" } });
    return { changed };
  });
}

export const updateListInput = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(80).optional(),
  rule: listRule.optional(),
  onNetwork: z.boolean().optional(),
});

export async function updateContactList(db: Queryable, input: z.input<typeof updateListInput>, actor: Actor) {
  const { id, name, rule, onNetwork } = updateListInput.parse(input);
  return withTransaction(db, async (client) => {
    const list = (
      await client.query<{ name: string; kind: string; on_network: boolean }>(
        "SELECT name, kind, on_network FROM crm_lists WHERE id = $1 FOR UPDATE",
        [id],
      )
    ).rows[0];
    if (!list) throw new AppError("NOT_FOUND", "liste introuvable");
    if (onNetwork ?? list.on_network) assertNetworkGroup(name ?? list.name, list.kind);
    if (rule && list.kind !== "dynamic") throw new AppError("INVALID_INPUT", "Seule une liste dynamique a une règle.");
    if (name) {
      const clash = await client.query("SELECT 1 FROM crm_lists WHERE lower(btrim(name)) = lower(btrim($1)) AND id <> $2", [name, id]);
      if (clash.rowCount) throw new AppError("CONFLICT", "Une liste porte déjà ce nom.");
      await client.query("UPDATE crm_lists SET name = $2 WHERE id = $1", [id, name]);
    }
    // Retirée de la carte, elle garde ses membres et ses réglages : la remontrer retrouve tout.
    if (onNetwork !== undefined) await client.query("UPDATE crm_lists SET on_network = $2 WHERE id = $1", [id, onNetwork]);
    if (rule) await client.query("UPDATE crm_lists SET rule = $2 WHERE id = $1", [id, JSON.stringify(rule)]);
    await emitEvent(client, { type: "crm.directory_changed", actor, payload: { what: "list" } });
    return { id };
  });
}

/** Supprimer une liste ne touche à aucun contact : seules ses adhésions partent avec elle. */
export async function deleteContactList(db: Queryable, id: string, actor: Actor) {
  return withTransaction(db, async (client) => {
    const removed = await client.query("DELETE FROM crm_lists WHERE id = $1", [id]);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "liste introuvable");
    // Ses réglages de groupe dans « Mon réseau » partent avec elle.
    await client.query("DELETE FROM crm_network_groups WHERE group_key = $1", [listGroupKey(id)]);
    await client.query("UPDATE crm_network_people SET main_group = NULL WHERE main_group = $1", [listGroupKey(id)]);
    await emitEvent(client, { type: "crm.directory_changed", actor, payload: { what: "list" } });
    return { removed: true };
  });
}

/** Aperçu d'une règle avant de l'enregistrer : le nombre et quelques noms. */
export async function previewRule(db: Queryable, rule: z.input<typeof listRule>): Promise<{ count: number; sample: string[] }> {
  const ids = await ruleMembers(db, listRule.parse(rule));
  const sample = ids.length
    ? (await searchDirectory(db, { ids: ids.slice(0, 200), limit: 5, sort: "name" })).people.map((p) => p.displayName)
    : [];
  return { count: ids.length, sample };
}

/** Favori ou non (la fiche montre le bouton dans le bon état). */
export async function isFavorite(db: Queryable, id: string): Promise<boolean> {
  return (await db.query("SELECT 1 FROM crm_people WHERE item_id = $1 AND favorite_at IS NOT NULL", [id])).rowCount === 1;
}
