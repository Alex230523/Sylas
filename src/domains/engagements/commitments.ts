import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { decryptField, encryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isLocalDate } from "../../lib/time";
import { foldText } from "../tasks/quick-add";
import { createTask } from "../tasks/tasks";
import { applyTransform } from "../transform/transform";
import { commonWords, doneIn, promisesIn, samePromise, topicWords } from "./detect";
import { recentTexts, sentenceHash, type SourceRef, type SourceText } from "./sources";

/**
 * « Ce que j'ai promis » (Communication V7, MSG9, étape 12C) : une vue commune aux Mails et aux Messages. SYLAS repère,
 * Alex tranche. Une promesse dite à la même personne dans deux canaux n'en fait qu'une ; « c'est fait » est montré comme
 * une preuve possible et ne ferme jamais rien tout seul.
 */
export type CommitmentSource = { ref: SourceRef; sentence: string; place: string; href: string; at: string; excerpt: string };
export type Commitment = {
  /** `null` : seulement repérée, rien n'est enregistré. */
  id: string | null;
  owner: "moi" | "autre";
  kind: "engagement" | "suggestion";
  status: "open" | "done";
  text: string;
  who: string;
  personId: string | null;
  contextId: string | null;
  dueOn: string | null;
  /** « Fin du mois », « vendredi » écrit un vendredi : dit tel quel, jamais transformé en date. */
  vague: string | null;
  sources: CommitmentSource[];
  proof: (Omit<CommitmentSource, "sentence"> & { sure: boolean }) | null;
  task: { id: string; title: string; done: boolean } | null;
};
export type CommitmentBoard = { mine: Commitment[]; theirs: Commitment[]; done: Commitment[]; partial: boolean };

/** Au-delà, la même phrase est une nouvelle promesse. */
const SAME_DAYS = 21;
const context = (id: string) => `commitments/${id}`;
type Row = {
  id: string;
  owner: "moi" | "autre";
  status: "open" | "done" | "ignored";
  content_encrypted: string | null;
  person_id: string | null;
  context_id: string | null;
  due_on: string | null;
  created_at: Date;
  task_id: string | null;
  task_title: string | null;
  task_done: boolean | null;
  proof_mail_id: string | null;
  proof_entry_id: string | null;
  sources: { type: "mail" | "message"; id: string; sentence: string }[];
};
type Draft = Commitment & { words: string[]; last: SourceText; hidden: boolean };

const sameWho = (a: { personId: string | null; who: string }, b: { personId: string | null; who: string }) =>
  (a.personId !== null && a.personId === b.personId) || foldText(a.who).trim() === foldText(b.who).trim();
const toSource = (t: SourceText, excerpt: string): CommitmentSource => ({
  ref: t.ref,
  sentence: sentenceHash(excerpt),
  place: t.group ? `${t.place} · ${t.threadTitle}` : t.place,
  href: t.href,
  at: t.at.toISOString(),
  excerpt,
});

async function stored(db: Queryable, id?: string): Promise<Row[]> {
  return (
    await db.query<Row>(
      `SELECT c.id, c.owner, c.status, c.content_encrypted, c.person_id, c.context_id, c.due_on::text, c.created_at,
              i.id AS task_id, i.title AS task_title, t.status = 'done' AS task_done, c.proof_mail_id, c.proof_entry_id,
              coalesce((SELECT jsonb_agg(jsonb_build_object('type', CASE WHEN s.mail_item_id IS NULL THEN 'message' ELSE 'mail' END,
                          'id', coalesce(s.mail_item_id, s.entry_id), 'sentence', s.sentence)) FROM commitment_sources s WHERE s.commitment_id = c.id), '[]') AS sources
         FROM commitments c
         LEFT JOIN items i ON i.id = c.task_item_id AND i.archived_at IS NULL LEFT JOIN tasks t ON t.item_id = i.id
        WHERE ($1::uuid IS NULL OR c.id = $1) AND (c.status <> 'done' OR c.updated_at > now() - interval '60 days' OR c.id = $1)
        ORDER BY c.created_at`,
      [id ?? null],
    )
  ).rows;
}

/** Les sources encore lisibles d'une promesse enregistrée : un fil devenu privé ou exclu se tait ici aussi. */
async function readableSources(db: Queryable, refs: SourceRef[]): Promise<Map<string, { place: string; href: string; at: Date }>> {
  const pick = (type: SourceRef["type"]) => refs.filter((r) => r.type === type).map((r) => r.id);
  const rows = (
    await db.query<{ key: string; place: string; href: string; at: Date }>(
      `SELECT 'message/' || e.id AS key, a.platform AS place, '/messages?fil=' || e.thread_id || '#bulle-' || e.id AS href, e.sent_at AS at
         FROM message_entries e JOIN message_threads t ON t.id = e.thread_id JOIN message_accounts a ON a.id = t.account_id
        WHERE e.id = ANY($1) AND e.deleted_at IS NULL AND t.excluded_at IS NULL AND NOT t.private_mode
       UNION ALL
       SELECT 'mail/' || m.item_id, 'Mails', '/mails/' || m.item_id, coalesce(m.sent_at, m.received_at) FROM mail_messages m
        WHERE m.item_id = ANY($2) AND m.folder NOT IN ('spam', 'trash')`,
      [pick("message"), pick("mail")],
    )
  ).rows;
  return new Map(rows.map((r) => [r.key, r]));
}

async function drafts(db: Queryable, keys: Keyring, now: Date): Promise<{ all: Draft[]; partial: boolean }> {
  const { texts, partial } = await recentTexts(db, keys, now);
  const rows = await stored(db);
  const byKey = new Map(texts.map((t) => [`${t.ref.type}/${t.ref.id}`, t]));
  const claimed = new Set(rows.flatMap((r) => r.sources.map((s) => `${s.type}/${s.id}/${s.sentence}`)));
  const readable = await readableSources(
    db,
    rows.flatMap((r) => [
      ...r.sources,
      ...(r.proof_mail_id ? [{ type: "mail" as const, id: r.proof_mail_id }] : []),
      ...(r.proof_entry_id ? [{ type: "message" as const, id: r.proof_entry_id }] : []),
    ]),
  );
  const all: Draft[] = [];
  for (const r of rows) {
    if (!r.content_encrypted || r.status === "ignored") continue;
    const content = JSON.parse(decryptField(keys, r.content_encrypted, context(r.id))) as { text: string; who: string };
    const sources = r.sources.flatMap((s): CommitmentSource[] => {
      const key = `${s.type}/${s.id}`;
      const at = readable.get(key);
      if (!at) return [];
      const text = byKey.get(key);
      const said = text && promisesIn(text.text, text.at).find((p) => sentenceHash(p.text) === s.sentence);
      return [
        {
          ref: { type: s.type, id: s.id },
          sentence: s.sentence,
          place: at.place,
          href: at.href,
          at: at.at.toISOString(),
          excerpt: said?.text ?? "",
        },
      ];
    });
    const proofRef: SourceRef | null = r.proof_mail_id
      ? { type: "mail", id: r.proof_mail_id }
      : r.proof_entry_id
        ? { type: "message", id: r.proof_entry_id }
        : null;
    const proof = proofRef && readable.get(`${proofRef.type}/${proofRef.id}`);
    const latest = sources.reduce((m, s) => Math.max(m, new Date(s.at).getTime()), 0);
    all.push({
      id: r.id,
      owner: r.owner,
      kind: "engagement",
      status: r.status,
      text: content.text,
      who: content.who,
      personId: r.person_id,
      contextId: r.context_id,
      dueOn: r.due_on,
      vague: null,
      sources,
      proof: proof ? { ref: proofRef, place: proof.place, href: proof.href, at: proof.at.toISOString(), excerpt: "", sure: true } : null,
      task: r.task_id ? { id: r.task_id, title: r.task_title!, done: r.task_done === true } : null,
      words: topicWords(content.text),
      last: { at: new Date(latest || r.created_at), thread: "" } as SourceText,
      // Toutes ses sources sont masquées (mode privé, exclusion) : la promesse l'est aussi. Effacées, elle reste à Alex.
      hidden: r.sources.length > 0 && sources.length === 0,
    });
  }
  for (const t of texts)
    for (const p of promisesIn(t.text, t.at)) {
      const source = toSource(t, p.text);
      if (claimed.has(`${t.ref.type}/${t.ref.id}/${source.sentence}`)) continue;
      const owner = t.mine ? "moi" : "autre";
      const twin = all.findLast(
        (c) =>
          c.owner === owner &&
          c.status === "open" &&
          sameWho(c, t) &&
          samePromise(c.words, p.words) &&
          Math.abs(t.at.getTime() - c.last.at.getTime()) < SAME_DAYS * 86_400_000,
      );
      if (twin) {
        twin.sources.push(source);
        twin.hidden = false;
        twin.words = [...new Set([...twin.words, ...p.words])];
        if (!twin.id) {
          twin.last = t;
          // La dernière échéance dite l'emporte ; ce qu'Alex a confirmé ne bouge pas.
          if (p.dueOn || p.vague) Object.assign(twin, { dueOn: p.dueOn, vague: p.vague });
          if (p.kind === "engagement") twin.kind = "engagement";
          twin.contextId ??= t.contextId;
          twin.personId ??= t.personId;
        }
        continue;
      }
      all.push({
        id: null,
        owner,
        kind: p.kind,
        status: "open",
        text: p.text,
        who: t.who,
        personId: t.personId,
        contextId: t.contextId,
        dueOn: p.dueOn,
        vague: p.vague,
        sources: [source],
        proof: null,
        task: null,
        words: p.words,
        last: t,
        hidden: false,
      });
    }
  // Une preuve : le même auteur, à la même personne, après la promesse. Sans sujet commun, elle reste « à vérifier ».
  for (const t of texts) {
    const done = doneIn(t.text);
    if (!done) continue;
    const open = all.filter(
      (c) => c.status === "open" && (c.owner === "moi") === t.mine && sameWho(c, t) && c.last.at.getTime() < t.at.getTime() && !c.hidden,
    );
    const about = open.filter((c) => commonWords(c.words, done.words).length > 0);
    const vague = done.words.length === 0 && open.length === 1 ? open : [];
    for (const c of about.length ? about : vague) {
      const { sentence: _sentence, ...source } = toSource(t, done.text);
      c.proof ??= { ...source, sure: about.length === 1 };
    }
  }
  return { all: all.filter((c) => !c.hidden), partial };
}

const strip = ({ words: _w, last: _l, hidden: _h, ...c }: Draft): Commitment => c;
const byDue = (a: Commitment, b: Commitment) =>
  Number(a.kind === "suggestion") - Number(b.kind === "suggestion") ||
  (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") ||
  (b.sources[0]?.at ?? "").localeCompare(a.sources[0]?.at ?? "");

export async function listCommitments(db: Queryable, keys: Keyring, now = new Date()): Promise<CommitmentBoard> {
  const { all, partial } = await drafts(db, keys, now);
  const list = all.map(strip);
  const open = list.filter((c) => c.status === "open").sort(byDue);
  return {
    mine: open.filter((c) => c.owner === "moi"),
    theirs: open.filter((c) => c.owner === "autre"),
    done: list.filter((c) => c.status === "done").reverse(),
    partial,
  };
}

const sourceRef = z.strictObject({ type: z.enum(["mail", "message"]), id: z.uuid() });
export const commitmentInput = z
  .strictObject({
    /** Une promesse déjà enregistrée… */
    id: z.uuid().optional(),
    /** …ou une phrase repérée, retrouvée et relue ici. */
    source: sourceRef.extend({ sentence: z.string().regex(/^[0-9a-f]{64}$/) }).optional(),
    status: z.enum(["open", "done", "ignored"]),
    text: z.string().trim().min(1, "Dis ce qui est promis.").max(300).optional(),
    dueOn: z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ").nullable().optional(),
    contextId: z
      .string()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      .nullable()
      .optional(),
    proof: sourceRef.nullable().optional(),
  })
  .refine((v) => (v.id === undefined) !== (v.source === undefined), "une promesse à la fois");

/** Confirmer, corriger, marquer accompli, rouvrir ou ignorer. Toutes les phrases réunies à l'écran suivent. */
export async function saveCommitment(
  db: Queryable,
  keys: Keyring,
  input: z.input<typeof commitmentInput>,
  actor: Actor,
  now = new Date(),
): Promise<{ id: string }> {
  const data = commitmentInput.parse(input);
  return withTransaction(db, async (client) => {
    // Une réponse à la fois : deux clics, ou le Mac et l'iPhone, ne font pas deux promesses.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('commitments', 0))");
    let id = data.id;
    if (!id && data.source) {
      const { type, id: ref, sentence } = data.source;
      id = (
        await client.query<{ commitment_id: string }>(
          `SELECT commitment_id FROM commitment_sources WHERE ${type === "mail" ? "mail_item_id" : "entry_id"} = $1 AND sentence = $2`,
          [ref, sentence],
        )
      ).rows[0]?.commitment_id;
    }
    const { all } = await drafts(client, keys, now);
    const found = all.find((c) =>
      id
        ? c.id === id
        : c.sources.some((s) => s.ref.type === data.source!.type && s.ref.id === data.source!.id && s.sentence === data.source!.sentence),
    );
    if (!found) throw new AppError("NOT_FOUND", "Cette promesse n'est plus là : son message a changé ou une réponse a déjà été donnée.");
    if (data.proof && !(await readableSources(client, [data.proof])).size) throw new AppError("NOT_FOUND", "Ce message n'existe plus.");
    if (data.contextId && !(await client.query("SELECT 1 FROM contexts WHERE id = $1 AND archived_at IS NULL", [data.contextId])).rowCount)
      throw new AppError("INVALID_INPUT", "Ce projet n'existe plus.");
    const target = found.id ?? randomUUID();
    const values = [
      target,
      data.status,
      data.status === "ignored"
        ? null
        : encryptField(keys, JSON.stringify({ text: data.text ?? found.text, who: found.who }), context(target)),
      data.contextId === undefined ? found.contextId : data.contextId,
      data.dueOn === undefined ? found.dueOn : data.dueOn,
      data.status === "done" && data.proof?.type === "mail" ? data.proof.id : null,
      data.status === "done" && data.proof?.type === "message" ? data.proof.id : null,
    ];
    if (found.id)
      await client.query(
        `UPDATE commitments SET status = $2, content_encrypted = $3, context_id = $4, due_on = $5, proof_mail_id = $6, proof_entry_id = $7 WHERE id = $1`,
        values,
      );
    else
      await client.query(
        `INSERT INTO commitments (id, status, content_encrypted, context_id, due_on, proof_mail_id, proof_entry_id, owner, person_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [...values, found.owner, found.personId],
      );
    for (const s of found.sources)
      await client.query(
        `INSERT INTO commitment_sources (commitment_id, mail_item_id, entry_id, sentence) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [target, s.ref.type === "mail" ? s.ref.id : null, s.ref.type === "message" ? s.ref.id : null, s.sentence],
      );
    await emitEvent(client, { type: "engagements.changed", actor, payload: { what: "promesse", state: data.status } });
    return { id: target };
  });
}

export const commitmentTaskInput = z.strictObject({ id: z.uuid() });

/** Une tâche pour une promesse confirmée : une seule, même dite dans deux canaux ou demandée deux fois. */
export async function commitmentTask(db: Queryable, keys: Keyring, input: z.input<typeof commitmentTaskInput>, actor: Actor) {
  const { id } = commitmentTaskInput.parse(input);
  return withTransaction(db, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('commitments', 0))");
    const row = (await stored(client, id))[0];
    if (!row?.content_encrypted) throw new AppError("NOT_FOUND", "Cette promesse n'est plus là.");
    if (row.task_id) return { taskId: row.task_id, created: false };
    if (row.status !== "open") throw new AppError("CONFLICT", "Cette promesse est déjà tenue : rouvre-la d'abord.");
    const { text, who } = JSON.parse(decryptField(keys, row.content_encrypted, context(id))) as { text: string; who: string };
    const title = (row.owner === "moi" ? `${text} (${who})` : `${who} doit : ${text}`).slice(0, 200);
    const readable = await readableSources(client, row.sources);
    const source = row.sources.find((s) => readable.has(`${s.type}/${s.id}`));
    let taskId: string;
    let created = true;
    if (source) {
      const column = source.type === "mail" ? "mail_item_id" : "entry_id";
      // Le même message peut porter deux promesses : la tâche de l'autre n'est pas celle-ci.
      const other = await client.query(
        `SELECT 1 FROM transformations x JOIN commitments c ON c.task_item_id = x.target_item_id WHERE x.${column} = $1 AND c.id <> $2`,
        [source.id, id],
      );
      const made = await applyTransform(
        client,
        keys,
        {
          source: { type: source.type, id: source.id },
          values: { kind: "task", title, dueOn: row.due_on, contextId: row.context_id },
          another: Boolean(other.rowCount),
        },
        actor,
      );
      taskId = made.href.split("/").at(-1)!;
      created = made.created;
    } else taskId = (await createTask(client, { title, dueOn: row.due_on, contextId: row.context_id }, actor)).id;
    await client.query("UPDATE commitments SET task_item_id = $2 WHERE id = $1", [id, taskId]);
    await emitEvent(client, { type: "engagements.changed", actor, payload: { what: "promesse", state: "tache" } });
    return { taskId, created };
  });
}

/** Reprendre une promesse ignorée par erreur : la réponse s'efface, SYLAS la propose de nouveau. */
export async function restoreCommitment(db: Queryable, input: z.input<typeof commitmentTaskInput>, actor: Actor) {
  const { id } = commitmentTaskInput.parse(input);
  return withTransaction(db, async (client) => {
    const gone = await client.query("DELETE FROM commitments WHERE id = $1 AND status = 'ignored'", [id]);
    if (!gone.rowCount) throw new AppError("NOT_FOUND", "Cette promesse n'est pas ignorée.");
    await emitEvent(client, { type: "engagements.changed", actor, payload: { what: "promesse", state: "relue" } });
    return { restored: true };
  });
}
