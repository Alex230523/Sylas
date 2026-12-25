import { createHash } from "node:crypto";
import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem } from "../../lib/items/items";
import { writableAddressBookFor } from "./address-books";
import { duplicatePairs, type DedupePerson, type DuplicateHint } from "./dedupe";
import { personDisplayName } from "./format";
import { IMPORT_FIELD_IDS, type Mapping } from "./import-fields";
import { MAX_IMPORT_COLUMNS, MAX_IMPORT_ROWS, openImportFile, type ImportFormat } from "./import-file";
import { completion, draftsOfCards, draftsOfTable, guessMapping, isUsable, type DraftRow, type Existing } from "./import-rows";
import { createPerson, updatePerson } from "./people";
import { MAX_PHOTO_BYTES, setPhoto } from "./photos";
import { sniffImage } from "../inventory/format";
import { inlinePhoto } from "./vcard";

/**
 * Importer des contacts depuis un fichier (Excel, CSV, vCard). Deux temps : l'aperçu n'écrit rien ; l'import relit le même
 * fichier et n'applique que ce qu'Alex a choisi ligne par ligne. Le fichier n'est jamais gardé.
 *
 * - Un doublon possible n'est jamais créé d'office : il attend un choix (laisser, compléter la fiche, créer quand même).
 * - Compléter ne remplace aucune valeur. Une fiche d'iCloud complétée part aussi vers iCloud : l'écran le dit avant.
 * - Une fiche créée reste dans SYLAS, sauf demande explicite.
 */
export const MAX_IMPORT_BYTES = 15 * 1024 * 1024;

/** `nouveau` ; `doublon` : la même personne ; `verifier` : peut-être ; `repete` : déjà plus haut dans le fichier ; `vide` : sans nom. */
export type RowStatus = "nouveau" | "doublon" | "verifier" | "repete" | "vide";
/** Une lettre par ligne du fichier, dans l'ordre : créer, créer malgré le doublon, compléter, laisser. */
export const CHOICES = { create: "c", force: "f", complete: "m", skip: "s" } as const;

export type PreviewRow = {
  line: number;
  name: string;
  detail: string;
  status: RowStatus;
  problems: string[];
  match: { id: string; name: string; reason: string; added: string[]; kept: string[]; icloud: boolean; editable: boolean } | null;
  /** Ligne du fichier où la même personne est déjà. */
  sameAs: number | null;
};
export type ImportPreview = {
  format: ImportFormat;
  digest: string;
  sheets: string[];
  sheet: number;
  columns: { title: string; field: (typeof IMPORT_FIELD_IDS)[number] | null; sample: string }[];
  rows: PreviewRow[];
  groups: number;
  icloud: boolean;
};

export const importSource = z.object({
  bytes: z.instanceof(Buffer).refine((b) => b.length > 0 && b.length <= MAX_IMPORT_BYTES, "fichier vide ou trop gros"),
  sheet: z.number().int().min(0).max(49).optional(),
  /** Le champ de chaque colonne, choisi par Alex ; absent : ce que SYLAS reconnaît. */
  mapping: z.array(z.enum(IMPORT_FIELD_IDS).nullable()).max(MAX_IMPORT_COLUMNS).optional(),
});
type Source = z.infer<typeof importSource>;

function read(source: Source) {
  const file = openImportFile(source.bytes, source.sheet);
  if (file.format === "vcf")
    return { format: file.format, sheets: [], sheet: 0, columns: [], drafts: draftsOfCards(file.cards), groups: file.groups };
  const guess = guessMapping(file.rows);
  const mapping: Mapping = guess.titles.map((_t, i) => (source.mapping ? (source.mapping[i] ?? null) : guess.mapping[i]!));
  const drafts = draftsOfTable(file, guess.header, guess.titles, mapping);
  if (drafts.length > MAX_IMPORT_ROWS) throw new AppError("TOO_LARGE", `Au plus ${MAX_IMPORT_ROWS} contacts par fichier.`);
  const sampleRow = (i: number) => file.rows.slice(guess.header + 1).find((r) => r.cells[i])?.cells[i] ?? "";
  return {
    format: file.format,
    sheets: file.sheets,
    sheet: file.sheet,
    columns: guess.titles.map((title, i) => ({ title: title.slice(0, 80), field: mapping[i]!, sample: sampleRow(i).slice(0, 60) })),
    drafts,
    groups: 0,
  };
}

type Known = Existing & { id: string; displayName: string; icloud: boolean; editable: boolean };

async function knownPeople(db: Queryable): Promise<Map<string, Known>> {
  const rows = await db.query<{
    item_id: string;
    title: string;
    given_name: string | null;
    family_name: string | null;
    organization: string | null;
    job_title: string | null;
    emails: Known["emails"];
    phones: Known["phones"];
    addresses: Known["addresses"] | null;
    birthday_month: number | null;
    birthday_day: number | null;
    birth_year: number | null;
    notes: string | null;
    tags: string[];
    linkedin_url: string | null;
    icloud: boolean;
    book_usable: boolean | null;
  }>(
    `SELECT p.item_id, i.title, p.given_name, p.family_name, p.organization, p.job_title, p.emails, p.phones, p.addresses,
            p.birthday_month, p.birthday_day, p.birth_year, p.notes, p.tags, p.linkedin_url,
            p.address_book_id IS NOT NULL AND p.sync_state <> 'local' AS icloud,
            (ab.writable AND ab.sync_enabled AND ab.removed_at IS NULL) AS book_usable
       FROM crm_people p JOIN items i ON i.id = p.item_id LEFT JOIN crm_address_books ab ON ab.id = p.address_book_id
      WHERE i.archived_at IS NULL AND p.merged_into IS NULL AND p.sync_state <> 'pending_delete'`,
  );
  return new Map(
    rows.rows.map((r) => [
      r.item_id,
      {
        id: r.item_id,
        displayName: r.title,
        givenName: r.given_name,
        familyName: r.family_name,
        organization: r.organization,
        jobTitle: r.job_title,
        emails: r.emails,
        phones: r.phones,
        addresses: r.addresses ?? [],
        birthday: r.birthday_month && r.birthday_day ? { month: r.birthday_month, day: r.birthday_day, year: r.birth_year } : null,
        notes: r.notes,
        tags: r.tags,
        linkedinUrl: r.linkedin_url,
        icloud: r.icloud,
        editable: !r.icloud || r.book_usable === true,
      },
    ]),
  );
}

const reasonOf = (hints: readonly DuplicateHint[]) =>
  hints
    .map((h) =>
      h.kind === "email"
        ? "même adresse mail"
        : h.kind === "phone"
          ? "même numéro"
          : h.kind === "shared_phone"
            ? "numéro partagé, noms différents"
            : h.kind === "name"
              ? h.score >= 0.99
                ? "même nom"
                : "nom proche"
              : h.kind === "birthday_same"
                ? "même anniversaire"
                : "anniversaires différents",
    )
    .filter((r, i, all) => all.indexOf(r) === i)
    .join(", ");

type Judged = { row: DraftRow; status: RowStatus; match: { person: Known; hints: DuplicateHint[] } | null; sameAs: number | null };

/** Chaque ligne face au carnet et aux lignes d'avant, avec les règles de « Doublons possibles ». */
function judge(drafts: readonly DraftRow[], known: ReadonlyMap<string, Known>): Judged[] {
  const LINE = "ligne:";
  const asPerson = ({ draft }: DraftRow, i: number): DedupePerson => ({
    ...draft,
    id: `${LINE}${i}`,
    displayName: personDisplayName(draft),
  });
  const usable = drafts.map((d) => isUsable(d.draft));
  const best = new Map<number, { person: Known; hints: DuplicateHint[]; strong: boolean }>();
  const repeated = new Map<number, number>();
  for (const pair of duplicatePairs([...known.values(), ...drafts.map(asPerson).filter((_p, i) => usable[i])])) {
    const strong = pair.strength === "strong";
    const lines = [pair.a, pair.b].filter((id) => id.startsWith(LINE)).map((id) => Number(id.slice(LINE.length)));
    if (lines.length === 2) {
      const [first, second] = lines.sort((x, y) => x - y) as [number, number];
      if (strong) repeated.set(second, Math.min(first, repeated.get(second) ?? first));
    } else if (lines.length === 1) {
      const person = known.get(pair.a.startsWith(LINE) ? pair.b : pair.a)!;
      const current = best.get(lines[0]!);
      // Un indice sûr l'emporte, puis le plus d'indices.
      const rank = (strongHint: boolean, hints: readonly DuplicateHint[]) => (strongHint ? 100 : 0) + hints.length;
      if (!current || rank(strong, pair.hints) > rank(current.strong, current.hints))
        best.set(lines[0]!, { person, hints: pair.hints, strong });
    }
  }
  return drafts.map((row, i) => {
    const match = best.get(i) ?? null;
    const sameAs = repeated.has(i) ? drafts[repeated.get(i)!]!.line : null;
    const status: RowStatus = !usable[i]
      ? "vide"
      : sameAs !== null
        ? "repete"
        : match
          ? match.strong
            ? "doublon"
            : "verifier"
          : "nouveau";
    return { row, status, match, sameAs };
  });
}

/** Le fichier et la façon de le lire : l'import refuse d'appliquer des choix faits sur une autre lecture. */
const digestOf = (source: Source, count: number) =>
  createHash("sha256")
    .update(source.bytes)
    .update(JSON.stringify([source.sheet ?? null, source.mapping ?? null, count]))
    .digest("hex")
    .slice(0, 32);

/** Lecture seule : ce que l'import ferait. */
export async function previewImport(db: Queryable, input: z.input<typeof importSource>): Promise<ImportPreview> {
  const source = importSource.parse(input);
  const { drafts, ...file } = read(source);
  const judged = judge(drafts, await knownPeople(db));
  return {
    ...file,
    digest: digestOf(source, drafts.length),
    icloud: (await writableAddressBookFor(db)) !== null,
    rows: judged.map(({ row, status, match, sameAs }) => {
      const { draft } = row;
      const plan = match ? completion(match.person, draft) : null;
      return {
        line: row.line,
        name: isUsable(draft) ? personDisplayName(draft) : (draft.phones[0]?.value ?? "Sans nom"),
        detail: [draft.jobTitle, draft.organization, draft.emails[0]?.value, draft.phones[0]?.value].filter(Boolean).join(" · "),
        status,
        problems: row.problems,
        sameAs,
        match:
          match && plan
            ? {
                id: match.person.id,
                name: match.person.displayName,
                reason: reasonOf(match.hints),
                added: plan.added,
                kept: plan.kept,
                icloud: match.person.icloud,
                editable: match.person.editable,
              }
            : null,
      };
    }),
  };
}

export const importInput = importSource.extend({
  digest: z.string().length(32),
  choices: z
    .string()
    .max(MAX_IMPORT_ROWS)
    .regex(/^[cfms]*$/),
  /** Une étiquette posée sur chaque fiche créée. */
  tag: z.string().trim().max(40).nullish(),
  inICloud: z.boolean().default(false),
});

export type ImportResult = { importId: string; created: number; completed: number; skipped: number; appeared: number };

export async function importContacts(db: Queryable, input: z.input<typeof importInput>, actor: Actor): Promise<ImportResult> {
  const data = importInput.parse(input);
  const { drafts, format } = read(data);
  if (data.digest !== digestOf(data, drafts.length) || data.choices.length !== drafts.length)
    throw new AppError("CONFLICT", "Le fichier ou ses colonnes ont changé depuis l'aperçu : refais l'aperçu.");
  if (!/[cfm]/.test(data.choices)) throw new AppError("INVALID_INPUT", "Aucun contact choisi.");
  return withTransaction(db, async (client) => {
    // Deux envois du même formulaire ne s'entremêlent pas ; le second retrouve les fiches du premier.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('crm.import'))`);
    if (data.inICloud && !(await writableAddressBookFor(client)))
      throw new AppError("CONFLICT", "Aucun carnet iCloud n'accepte d'écriture : décoche « Créer aussi dans iCloud ».");
    const known = await knownPeople(client);
    const importId = (
      await client.query<{ id: string }>(`INSERT INTO crm_imports (format, in_icloud) VALUES ($1, $2) RETURNING id`, [
        format,
        data.inICloud,
      ])
    ).rows[0]!.id;
    let [created, completed, appeared] = [0, 0, 0];
    const touched = new Set<string>();
    for (const [i, { row, status, match }] of judge(drafts, known).entries()) {
      const choice = data.choices[i];
      const { draft } = row;
      if (choice === CHOICES.skip || status === "vide") continue;
      if (choice === CHOICES.complete) {
        // Deux lignes pour la même fiche : la seconde partirait d'un état dépassé.
        if (!match || !match.person.editable || touched.has(match.person.id)) continue;
        const { patch, linkedinUrl } = completion(match.person, draft);
        if (Object.keys(patch).length) await updatePerson(client, match.person.id, patch, actor);
        if (linkedinUrl)
          await client.query(`UPDATE crm_people SET linkedin_url = $2 WHERE item_id = $1 AND linkedin_url IS NULL`, [
            match.person.id,
            linkedinUrl,
          ]);
        if (Object.keys(patch).length || linkedinUrl) completed++;
        touched.add(match.person.id);
        continue;
      }
      // « Nouveau » dans l'aperçu, connu maintenant (double envoi, relève d'iCloud) : pas de seconde fiche.
      if (choice === CHOICES.create && status !== "nouveau") {
        appeared++;
        continue;
      }
      const { linkedinUrl, ...fields } = draft;
      const tags = [...new Set([...fields.tags, ...(data.tag ? [data.tag.toLowerCase()] : [])])];
      const person = await createPerson(client, { ...fields, tags, inICloud: data.inICloud }, actor);
      await client.query(`UPDATE crm_people SET import_id = $2, linkedin_url = $3 WHERE item_id = $1`, [person.id, importId, linkedinUrl]);
      const photo = row.card ? inlinePhoto(row.card) : null;
      if (photo && photo.byteLength <= MAX_PHOTO_BYTES && sniffImage(photo))
        await setPhoto(client, { id: person.id, bytes: new Uint8Array(photo) }, actor);
      created++;
    }
    const skipped = drafts.length - created - completed;
    await client.query(`UPDATE crm_imports SET created_count = $2, completed_count = $3, skipped_count = $4 WHERE id = $1`, [
      importId,
      created,
      completed,
      skipped,
    ]);
    await audit(client, {
      actor,
      action: "crm.imported",
      target: `contacts:${format}`,
      details: { created, completed, skipped, icloud: data.inICloud },
    });
    await emitEvent(client, { type: "crm.contacts_imported", actor, payload: { format, created, completed, skipped } });
    return { importId, created, completed, skipped, appeared };
  });
}

// ── Imports passés ───────────────────────────────────────────────────────────────────────────

/**
 * Une fiche créée par un import et restée telle quelle : seulement dans SYLAS, jamais modifiée, sans lien, rôle, rencontre
 * ni conversation ajoutés depuis. Elle seule part avec « Annuler ».
 */
const UNTOUCHED = `p.import_id = m.id AND i.archived_at IS NULL AND p.merged_into IS NULL AND p.sync_state = 'local' AND i.updated_at <= m.created_at
  AND NOT EXISTS (SELECT 1 FROM item_links l WHERE (l.from_item_id = p.item_id OR l.to_item_id = p.item_id) AND l.created_at > m.created_at)
  AND NOT EXISTS (SELECT 1 FROM crm_person_roles r WHERE r.person_item_id = p.item_id)
  AND NOT EXISTS (SELECT 1 FROM crm_encounter_people e WHERE e.person_id = p.item_id)
  AND NOT EXISTS (SELECT 1 FROM message_threads t WHERE t.person_id = p.item_id)`;

export type PastImport = {
  id: string;
  format: ImportFormat;
  at: string;
  icloud: boolean;
  created: number;
  completed: number;
  skipped: number;
  undone: boolean;
  removable: number;
};

export async function listImports(db: Queryable, limit = 5): Promise<PastImport[]> {
  const rows = await db.query<Omit<PastImport, "at"> & { at: Date }>(
    `SELECT m.id, m.format, m.created_at AS at, m.in_icloud AS icloud, m.created_count AS created, m.completed_count AS completed,
            m.skipped_count AS skipped, m.undone_at IS NOT NULL AS undone,
            (SELECT count(*)::int FROM crm_people p JOIN items i ON i.id = p.item_id WHERE ${UNTOUCHED}) AS removable
       FROM crm_imports m ORDER BY m.created_at DESC, m.id LIMIT $1`,
    [limit],
  );
  return rows.rows.map((r) => ({ ...r, at: r.at.toISOString() }));
}

export const undoImportInput = z.strictObject({ id: z.uuid() });

/** Retire (archive) les fiches créées et restées intactes. Rien n'est supprimé dans iCloud ; les fiches complétées restent. */
export async function undoImport(
  db: Queryable,
  input: z.input<typeof undoImportInput>,
  actor: Actor,
): Promise<{ removed: number; kept: number }> {
  const { id } = undoImportInput.parse(input);
  return withTransaction(db, async (client) => {
    const found = await client.query<{ created: number; undone: boolean }>(
      `SELECT created_count AS created, undone_at IS NOT NULL AS undone FROM crm_imports WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!found.rows[0]) throw new AppError("NOT_FOUND", "Import introuvable.");
    if (found.rows[0].undone) throw new AppError("CONFLICT", "Cet import est déjà annulé.");
    const people = await client.query<{ item_id: string }>(
      `SELECT p.item_id FROM crm_imports m, crm_people p JOIN items i ON i.id = p.item_id WHERE m.id = $1 AND ${UNTOUCHED} FOR UPDATE OF p`,
      [id],
    );
    for (const p of people.rows) await archiveItem(client, p.item_id, actor);
    await client.query(`UPDATE crm_imports SET undone_at = now() WHERE id = $1`, [id]);
    const result = { removed: people.rows.length, kept: found.rows[0].created - people.rows.length };
    await audit(client, { actor, action: "crm.import_undone", target: id, details: result });
    await emitEvent(client, { type: "crm.import_undone", actor, payload: result });
    return result;
  });
}
