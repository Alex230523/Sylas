import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { ownAddresses } from "../mail/blocked";
import { addPersonRole } from "./identities";
import { createPerson, getPerson, updatePerson } from "./people";
import { readProposalName } from "./proposal-names";
import { isAutomaticAddress, looksLikePhone, looseNameKey, parseProposalKey, proposalKey, type ProposalKind } from "./proposals-format";
import { readSignature } from "./signature";

/**
 * Fiches proposées (29/12/2026) : les personnes avec qui Alex échange vraiment et qui n'ont pas de fiche.
 *
 * - Mails : une adresse qui lui a écrit ET à qui il a écrit, hors envois en nombre et adresses automatiques.
 * - Conversations : un fil direct sans fiche, où chacun a écrit au moins une fois.
 *
 * Rien n'est stocké : la liste se recalcule. Rien n'est créé sans qu'Alex le choisisse. Une proposition
 * écartée ne revient pas (`crm_proposal_dismissals`).
 */

/** Une adresse ou une conversation : ce qui a fait naître la proposition. */
export type ProposalSource = {
  key: string;
  kind: ProposalKind;
  /** L'adresse (mail) ou le nom de la plateforme (conversation). */
  source: string;
  /** Le numéro, quand la plateforme ne donne qu'un numéro pour nom. */
  phone: string | null;
  received: number;
  sent: number;
  lastAt: string;
};

/**
 * Une proposition : une personne (ou une entreprise), et toutes les adresses et conversations qui portent son
 * nom (1er janvier 2027). Deux adresses et une conversation de la même personne font une seule ligne, donc une
 * seule fiche ; l'écran peut les séparer.
 */
export type ContactProposal = {
  /** La clé de sa première source : elle identifie la ligne. */
  key: string;
  sources: ProposalSource[];
  nameKind: "person" | "organization";
  givenName: string;
  familyName: string;
  organization: string;
  jobTitle: string;
  /** D'où vient l'organisation proposée : la signature d'un mail, le nom affiché, ou le domaine de l'adresse. */
  organizationFrom: "signature" | "name" | "address" | null;
  jobTitleFrom: "signature" | null;
  /** Le nom tel qu'il était écrit, quand SYLAS l'a corrigé (majuscules, ordre) ou qu'il doute. */
  written: string | null;
  doubt: string | null;
  received: number;
  sent: number;
  lastAt: string;
  /** Une fiche qui porte déjà ce nom : la relier évite un doublon. */
  match: { id: string; name: string } | null;
};

/** Au-delà, ce n'est plus une liste qu'on relit d'un coup d'œil. */
const LIMIT = 60;
/** On ne remonte pas plus loin : quelqu'un à qui Alex n'a pas écrit depuis deux ans n'est pas « en cours ». */
const WINDOW_DAYS = 730;

type MailRow = { email: string; name: string | null; received: number; sent: number; last_at: Date };
type ThreadRow = { id: string; title: string; platform: string; received: number; sent: number; last_at: Date };

async function mailCandidates(db: Queryable, since: Date): Promise<MailRow[]> {
  const own = await ownAddresses(db);
  const rows = (
    await db.query<MailRow>(
      `WITH received AS (
         SELECT lower(m.from_address) AS email, count(*)::int AS received, max(m.received_at) AS last_in,
                (array_agg(m.from_name ORDER BY m.received_at DESC) FILTER (WHERE coalesce(m.from_name, '') <> ''))[1] AS name
           FROM mail_messages m JOIN items i ON i.id = m.item_id
          WHERE m.folder IN ('inbox', 'archive', 'other') AND NOT m.is_bulk AND m.list_id IS NULL AND m.list_unsubscribe IS NULL
            AND m.from_address IS NOT NULL AND m.received_at >= $2 AND i.archived_at IS NULL
          GROUP BY 1
       ), sent AS (
         SELECT lower(t->>'address') AS email, count(DISTINCT m.item_id)::int AS sent, max(m.received_at) AS last_out
           FROM mail_messages m JOIN items i ON i.id = m.item_id CROSS JOIN LATERAL jsonb_array_elements(m.to_addresses) t
          WHERE m.folder = 'sent' AND m.received_at >= $2 AND i.archived_at IS NULL
          GROUP BY 1
       )
       SELECT r.email, r.name, r.received, s.sent, greatest(r.last_in, s.last_out) AS last_at
         FROM received r JOIN sent s USING (email)
        WHERE r.email <> ALL($1::text[])
          AND NOT EXISTS (SELECT 1 FROM crm_emails e WHERE e.email = r.email)
          AND NOT EXISTS (SELECT 1 FROM crm_proposal_dismissals d WHERE d.kind = 'mail' AND d.ref = r.email)
        ORDER BY (r.received + s.sent) DESC, last_at DESC, r.email
        LIMIT $3`,
      [own, since, LIMIT * 2],
    )
  ).rows;
  return rows.filter((r) => !isAutomaticAddress(r.email)).slice(0, LIMIT);
}

async function threadCandidates(db: Queryable, keys: Keyring, since: Date): Promise<ThreadRow[]> {
  const rows = (
    await db.query<{ id: string; title: string; platform: string; received: number; sent: number; last_at: Date }>(
      `SELECT t.id, t.title_encrypted AS title, a.platform, c.received, c.sent, t.last_message_at AS last_at
         FROM message_threads t JOIN message_accounts a ON a.id = t.account_id
         CROSS JOIN LATERAL (
           SELECT count(*) FILTER (WHERE e.direction = 'in')::int AS received, count(*) FILTER (WHERE e.direction = 'out')::int AS sent
             FROM message_entries e WHERE e.thread_id = t.id AND e.deleted_at IS NULL
         ) c
        WHERE t.kind = 'direct' AND t.person_id IS NULL AND t.excluded_at IS NULL AND NOT t.private_mode
          AND t.title_encrypted IS NOT NULL AND t.last_message_at >= $1 AND c.received > 0 AND c.sent > 0
          AND NOT EXISTS (SELECT 1 FROM crm_proposal_dismissals d WHERE d.kind = 'thread' AND d.ref = t.id::text)
        ORDER BY (c.received + c.sent) DESC, t.last_message_at DESC, t.id
        LIMIT $2`,
      [since, LIMIT],
    )
  ).rows;
  return rows.map((r) => ({ ...r, title: decryptField(keys, r.title, `message_threads/${r.id}`) }));
}

/** Les fiches existantes, par nom sans accents ni ordre : pour dire « cette personne a peut-être déjà une fiche ». */
async function peopleByName(db: Queryable): Promise<Map<string, { id: string; name: string }>> {
  const rows = (
    await db.query<{ id: string; title: string }>(
      `SELECT i.id, i.title FROM crm_people p JOIN items i ON i.id = p.item_id
        WHERE i.archived_at IS NULL AND p.sync_state <> 'pending_delete' ORDER BY i.created_at`,
    )
  ).rows;
  const byName = new Map<string, { id: string; name: string }>();
  for (const row of rows) {
    const key = looseNameKey(row.title);
    // Un nom d'un seul mot (« Camille ») désigne trop de monde pour être un indice.
    if (key.includes(" ") && !byName.has(key)) byName.set(key, { id: row.id, name: row.title });
  }
  return byName;
}

/** Les derniers mails écrits par ces adresses, pour y lire une signature. Trois par adresse, récents d'abord. */
async function recentBodies(db: Queryable, emails: string[], since: Date): Promise<Map<string, string[]>> {
  const bodies = new Map<string, string[]>();
  if (!emails.length) return bodies;
  const rows = await db.query<{ email: string; body: string }>(
    `SELECT email, body FROM (
       SELECT lower(m.from_address) AS email, left(m.body_text, 100000) AS body,
              row_number() OVER (PARTITION BY lower(m.from_address) ORDER BY m.received_at DESC) AS rank
         FROM mail_messages m JOIN items i ON i.id = m.item_id
        WHERE lower(m.from_address) = ANY($1::text[]) AND m.folder NOT IN ('sent', 'drafts', 'spam', 'trash')
          AND m.body_text IS NOT NULL AND m.received_at >= $2 AND NOT m.is_bulk AND i.archived_at IS NULL
     ) recent WHERE rank <= 3 ORDER BY email, rank`,
    [emails, since],
  );
  for (const row of rows.rows) bodies.set(row.email, [...(bodies.get(row.email) ?? []), row.body]);
  return bodies;
}

type Draft = ContactProposal & { raw: string };

export async function listContactProposals(db: Queryable, keys: Keyring, now = new Date()): Promise<ContactProposal[]> {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const [mails, threads, known] = await Promise.all([mailCandidates(db, since), threadCandidates(db, keys, since), peopleByName(db)]);
  const draft = (raw: string | null, email: string | null, source: ProposalSource): Draft => {
    const name = readProposalName(raw, email);
    const shown = [name.givenName, name.familyName].filter(Boolean).join(" ") || name.organization;
    const cleanRaw = (raw ?? "").replace(/\s+/g, " ").trim();
    return {
      key: source.key,
      sources: [source],
      nameKind: name.kind,
      givenName: name.givenName,
      familyName: name.familyName,
      organization: name.organization,
      jobTitle: "",
      // L'organisation d'une entreprise est son nom ; pour une personne, elle vient du nom affiché ou du domaine.
      organizationFrom:
        !name.organization || name.kind === "organization"
          ? null
          : email && !/[(|]|\b(from|chez|via|at)\b/i.test(cleanRaw)
            ? "address"
            : "name",
      jobTitleFrom: null,
      written: name.doubt || (cleanRaw && looseNameKey(cleanRaw) === looseNameKey(shown) && cleanRaw !== shown) ? cleanRaw : null,
      doubt: name.doubt,
      received: source.received,
      sent: source.sent,
      lastAt: source.lastAt,
      match: null,
      raw: cleanRaw,
    };
  };
  const drafts: Draft[] = [
    ...mails.map((m) =>
      draft(m.name, m.email, {
        key: proposalKey("mail", m.email),
        kind: "mail",
        source: m.email,
        phone: null,
        received: m.received,
        sent: m.sent,
        lastAt: m.last_at.toISOString(),
      }),
    ),
    ...threads.map((t) =>
      draft(t.title, null, {
        key: proposalKey("thread", t.id),
        kind: "thread",
        source: t.platform,
        phone: looksLikePhone(t.title) ? t.title.trim() : null,
        received: t.received,
        sent: t.sent,
        lastAt: t.last_at.toISOString(),
      }),
    ),
  ];

  // Une seule ligne par personne : même prénom et même nom (accents, casse et ordre mis à part). Un prénom seul
  // désigne trop de monde, et une entreprise n'est pas rapprochée d'une autre.
  const groups = new Map<string, Draft>();
  const out: Draft[] = [];
  for (const d of drafts) {
    const nameKey = d.nameKind === "person" && d.givenName && d.familyName ? looseNameKey(`${d.givenName} ${d.familyName}`) : null;
    const into = nameKey ? groups.get(nameKey) : undefined;
    if (!into) {
      if (nameKey) groups.set(nameKey, d);
      out.push(d);
      continue;
    }
    into.sources.push(...d.sources);
    into.received += d.received;
    into.sent += d.sent;
    if (d.lastAt > into.lastAt) into.lastAt = d.lastAt;
    if (!into.organization && d.organization) [into.organization, into.organizationFrom] = [d.organization, d.organizationFrom];
    // Une lecture sûre l'emporte sur un doute : « Laura Gettemans » écrit proprement ailleurs lève le doute.
    if (into.doubt && !d.doubt) [into.givenName, into.familyName, into.doubt, into.written] = [d.givenName, d.familyName, null, d.written];
  }

  // La signature de ses mails dit sa fonction et son employeur : la plus récente qui se lit fait foi.
  const named = out.filter((d) => d.nameKind === "person" && d.givenName && d.familyName);
  const bodies = await recentBodies(
    db,
    named.flatMap((d) => d.sources.filter((x) => x.kind === "mail").map((x) => x.source)),
    since,
  );
  for (const d of named) {
    for (const source of d.sources) {
      const reading = (bodies.get(source.source) ?? [])
        .map((body) => readSignature(body, { givenName: d.givenName, familyName: d.familyName }))
        .find((r) => r !== null);
      if (!reading) continue;
      if (reading.jobTitle) [d.jobTitle, d.jobTitleFrom] = [reading.jobTitle.slice(0, 200), "signature"];
      if (reading.organization) [d.organization, d.organizationFrom] = [reading.organization.slice(0, 200), "signature"];
      break;
    }
  }

  return out
    .map(({ raw: _raw, ...d }): ContactProposal => ({
      ...d,
      sources: [...d.sources].sort((a, b) => b.received + b.sent - (a.received + a.sent)),
      match: d.nameKind === "person" ? (known.get(looseNameKey(`${d.givenName} ${d.familyName}`)) ?? null) : null,
    }))
    .sort((a, b) => b.received + b.sent - (a.received + a.sent) || b.lastAt.localeCompare(a.lastAt));
}

/** Combien de propositions attendent : le lien de la page Contacts. Sans déchiffrer un seul nom. */
export async function countContactProposals(db: Queryable, now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const [mails, threads] = await Promise.all([
    mailCandidates(db, since),
    db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM message_threads t
        WHERE t.kind = 'direct' AND t.person_id IS NULL AND t.excluded_at IS NULL AND NOT t.private_mode
          AND t.title_encrypted IS NOT NULL AND t.last_message_at >= $1
          AND EXISTS (SELECT 1 FROM message_entries e WHERE e.thread_id = t.id AND e.direction = 'in' AND e.deleted_at IS NULL)
          AND EXISTS (SELECT 1 FROM message_entries e WHERE e.thread_id = t.id AND e.direction = 'out' AND e.deleted_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM crm_proposal_dismissals d WHERE d.kind = 'thread' AND d.ref = t.id::text)`,
      [since],
    ),
  ]);
  return mails.length + Math.min(threads.rows[0]?.n ?? 0, LIMIT);
}

// ── Décisions d'Alex ─────────────────────────────────────────────────────

const keySchema = z
  .string()
  .max(340)
  .refine((key) => parseProposalKey(key) !== null, "proposition inconnue");
const nameSchema = z.string().trim().max(200);

/** Les adresses et conversations réunies dans une même fiche. */
const GROUP_MAX = 12;
const keysSchema = z
  .array(keySchema)
  .min(1)
  .max(GROUP_MAX)
  .refine((list) => new Set(list).size === list.length, "la même source deux fois");

export const acceptProposalsInput = z.strictObject({
  entries: z
    .array(
      z.strictObject({
        /** Une fiche pour toutes ces sources : les adresses s'y ajoutent, les conversations s'y rattachent. */
        keys: keysSchema,
        givenName: nameSchema,
        familyName: nameSchema,
        organization: nameSchema.default(""),
        jobTitle: nameSchema.default(""),
        /** Relier la fiche à un projet dès la création, avec son rôle. */
        role: z.strictObject({ contextId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/), typeId: z.string().min(1).max(60) }).nullish(),
      }),
    )
    .min(1)
    .max(LIMIT),
  /** Créer aussi les fiches dans les contacts iCloud (si un carnet modifiable existe). */
  inICloud: z.boolean(),
});
export const attachProposalInput = z.strictObject({ keys: keysSchema, personId: z.uuid() });
export const dismissProposalsInput = z.strictObject({
  keys: z
    .array(keySchema)
    .min(1)
    .max(LIMIT * GROUP_MAX),
});

/** Le fil d'une proposition, encore sans fiche : verrouillé le temps de le relier. */
async function lockOpenThread(db: Queryable, keys: Keyring, id: string): Promise<{ title: string }> {
  if (!z.uuid().safeParse(id).success) throw new AppError("INVALID_INPUT", "Conversation inconnue.");
  const row = (
    await db.query<{ title: string | null; person_id: string | null; kind: string }>(
      "SELECT title_encrypted AS title, person_id, kind FROM message_threads WHERE id = $1 FOR UPDATE",
      [id],
    )
  ).rows[0];
  if (!row || row.kind !== "direct") throw new AppError("NOT_FOUND", "Conversation introuvable.");
  if (row.person_id) throw new AppError("CONFLICT", "Cette conversation a déjà une fiche. Actualise la page.");
  return { title: row.title ? decryptField(keys, row.title, `message_threads/${id}`) : "" };
}

const linkThread = (db: Queryable, threadId: string, personId: string) =>
  db.query("UPDATE message_threads SET person_id = $2, link_revision = link_revision + 1 WHERE id = $1", [threadId, personId]);

/** Crée les fiches choisies. Tout ou rien : une proposition qui n'est plus valable annule le lot, et le dit. */
export async function acceptProposals(db: Queryable, keys: Keyring, input: z.input<typeof acceptProposalsInput>, actor: Actor) {
  const data = acceptProposalsInput.parse(input);
  return withTransaction(db, async (client) => {
    let created = 0;
    for (const entry of data.entries) {
      const emails: string[] = [];
      const phones: string[] = [];
      const threadIds: string[] = [];
      for (const key of entry.keys) {
        const { kind, ref } = parseProposalKey(key)!;
        if (kind === "mail") {
          if (!z.email().safeParse(ref).success) throw new AppError("INVALID_INPUT", "Adresse invalide.");
          const taken = await client.query("SELECT 1 FROM crm_emails WHERE email = $1", [ref]);
          if (taken.rowCount) throw new AppError("CONFLICT", `${ref} a déjà une fiche. Actualise la page.`);
          emails.push(ref);
        } else {
          const thread = await lockOpenThread(client, keys, ref);
          if (looksLikePhone(thread.title) && !phones.includes(thread.title.trim())) phones.push(thread.title.trim());
          threadIds.push(ref);
        }
      }
      const named = entry.givenName || entry.familyName || entry.organization;
      // Une adresse seule suffit à une fiche ; une conversation sans aucun nom, non.
      if (!named && !emails.length) throw new AppError("INVALID_INPUT", "Donne un nom à chaque fiche cochée.");
      const person = await createPerson(
        client,
        {
          givenName: entry.givenName || undefined,
          familyName: entry.familyName || undefined,
          organization: entry.organization || undefined,
          jobTitle: entry.jobTitle || undefined,
          emails: emails.map((value) => ({ label: null, value })),
          phones: phones.map((value) => ({ label: null, value })),
          inICloud: data.inICloud,
        },
        actor,
      );
      for (const threadId of threadIds) await linkThread(client, threadId, person.id);
      if (entry.role)
        await addPersonRole(client, { personId: person.id, typeId: entry.role.typeId, contextId: entry.role.contextId }, actor);
      created += 1;
    }
    await emitEvent(client, { type: "crm.proposals_decided", actor, payload: { created, attached: 0, dismissed: 0 } });
    return { created };
  });
}

/** Relie une proposition à une fiche qui existe déjà : ses adresses s'ajoutent à la fiche, ses conversations s'y rattachent. */
export async function attachProposal(db: Queryable, keys: Keyring, input: z.input<typeof attachProposalInput>, actor: Actor) {
  const data = attachProposalInput.parse(input);
  return withTransaction(db, async (client) => {
    const person = await getPerson(client, data.personId);
    if (!person) throw new AppError("NOT_FOUND", "Fiche introuvable.");
    const emails = [...person.emails];
    for (const key of data.keys) {
      const { kind, ref } = parseProposalKey(key)!;
      if (kind === "mail") {
        if (!z.email().safeParse(ref).success) throw new AppError("INVALID_INPUT", "Adresse invalide.");
        if (!emails.some((e) => e.value.toLowerCase() === ref)) emails.push({ label: null, value: ref });
      } else {
        await lockOpenThread(client, keys, ref);
        await linkThread(client, ref, person.id);
      }
    }
    if (emails.length > person.emails.length) await updatePerson(client, person.id, { emails }, actor);
    await emitEvent(client, { type: "crm.proposals_decided", actor, payload: { created: 0, attached: data.keys.length, dismissed: 0 } });
    return { attached: true };
  });
}

/** Écarte des propositions : elles ne reviennent plus. Rien n'est supprimé ailleurs. */
export async function dismissProposals(db: Queryable, input: z.input<typeof dismissProposalsInput>, actor: Actor) {
  return withTransaction(db, async (client) => {
    for (const key of input.keys) {
      const { kind, ref } = parseProposalKey(key)!;
      await client.query("INSERT INTO crm_proposal_dismissals (kind, ref) VALUES ($1, $2) ON CONFLICT DO NOTHING", [kind, ref]);
    }
    await emitEvent(client, { type: "crm.proposals_decided", actor, payload: { created: 0, attached: 0, dismissed: input.keys.length } });
    return { dismissed: input.keys.length };
  });
}
