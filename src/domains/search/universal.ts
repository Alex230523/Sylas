import { inProjectSql } from "../messages/projects";
import { decryptField, type Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { isModuleEnabled } from "../../lib/modules/settings";
import { searchDirectory } from "../crm/directory";
import { exploreSkills, type SkillHit } from "../crm/skills";
import { INSIGHT_CONTEXT } from "../documents/reading";
import { DOCUMENT_CONTEXT, openText } from "../documents/secure";
import { findAmountDue } from "../mail/bill-details";
import { chips, SOURCE_LABEL, type Chip, type ContextOption, type Plan, type Source } from "./interpret";

/**
 * Le moteur de la recherche universelle (Communication V7, 12.3 et C3) : il exécute un PLAN structuré
 * (`interpret.ts`), source par source, et seulement ce plan. Lecture seule : aucune question ne modifie ni
 * n'envoie quoi que ce soit.
 *
 * Droits : un module coupé n'est pas cherché ; une conversation exclue ou privée, un document d'identité ou de santé
 * n'entrent ni dans les résultats ni dans les compteurs. Chaque source dit si elle a pu tout vérifier : « aucun
 * résultat » (tout lu, rien trouvé) n'est pas « impossible de vérifier » (donnée absente, historique incomplet).
 */
export type Hit = {
  source: Source;
  id: string;
  title: string;
  excerpt: string | null;
  /** Le jour du fait (réception, rencontre, document), en Bruxelles. */
  date: string | null;
  href: string;
  /** Ce qui justifie le résultat : montant lu, lieu de la rencontre, lien connu… */
  detail: string | null;
};

export type SourceResult = {
  source: Source;
  /** `ok` : tout lu ; `partial` : une partie seulement ; `unavailable` : impossible de vérifier ; `off` : module coupé. */
  status: "ok" | "partial" | "unavailable" | "off";
  note: string | null;
  hits: Hit[];
  /** Les résultats qui n'ont pas pu être vérifiés (montant non précisé…), montrés à part et jamais comptés. */
  unsure: Hit[];
};

export type SearchAnswer = { plan: Plan; chips: Chip[]; answer: string; sources: SourceResult[] };

const MAX_HITS = 20;
const MESSAGE_WINDOW = 3_000;
const MODULE: Record<Source, string> = { mails: "mails", messages: "messages", contacts: "crm", documents: "documents" };

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const day = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Brussels" }).format(d);
const euros = (cents: number) => `${(cents / 100).toLocaleString("fr-BE", { minimumFractionDigits: cents % 100 ? 2 : 0 })} €`;

/** Un court extrait autour du premier mot trouvé (sinon le début), sur une ligne. */
export function excerptOf(text: string | null, terms: readonly string[], size = 160): string | null {
  if (!text) return null;
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return null;
  const folded = fold(flat);
  const at =
    terms
      .map((t) => folded.indexOf(t))
      .filter((i) => i >= 0)
      .sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, at - 60);
  return `${start > 0 ? "…" : ""}${flat.slice(start, start + size)}${start + size < flat.length ? "…" : ""}`;
}

const MEETING = /\b(?:reunions?|rendez-vous|rdv|invitations?|meetings?|visio|on se voit)\b/;

const periodSql = (column: string, from: string, to: string) =>
  `(${from}::date IS NULL OR ${column} >= (${from}::date::timestamp AT TIME ZONE 'Europe/Brussels'))
   AND (${to}::date IS NULL OR ${column} < (${to}::date::timestamp AT TIME ZONE 'Europe/Brussels'))`;

// ── Mails ───────────────────────────────────────────────────────────────────────────────────────

type MailRow = {
  id: string;
  subject: string;
  from_name: string | null;
  from_address: string | null;
  to_addresses: { name: string | null; address: string }[];
  received_at: Date;
  folder: string;
  connector_id: string;
  body_text: string | null;
};

async function searchMails(db: Queryable, plan: Plan): Promise<SourceResult> {
  const terms = plan.terms.join(" ");
  const rows = (
    await db.query<MailRow>(
      `SELECT i.id, coalesce(nullif(m.subject, ''), i.title) AS subject, m.from_name, m.from_address, m.to_addresses, m.received_at,
              m.folder, m.connector_id, m.body_text
         FROM mail_messages m JOIN items i ON i.id = m.item_id LEFT JOIN mail_triage t ON t.item_id = m.item_id
        WHERE i.archived_at IS NULL AND m.folder NOT IN ('spam', 'trash', 'drafts')
          AND ($1::text = '' OR m.body_search @@ websearch_to_tsquery('sylas_fr', $1) OR i.search_vector @@ websearch_to_tsquery('sylas_fr', $1))
          AND ${periodSql("m.received_at", "$2", "$3")}
          AND ($4::text IS NULL OR i.context_id = $4)
          AND (NOT $5 OR t.type = 'facture')
          AND (NOT $6 OR m.body_search @@ websearch_to_tsquery('sylas_fr', 'réunion or rendez-vous or invitation or meeting or visio')
               OR i.search_vector @@ websearch_to_tsquery('sylas_fr', 'réunion or rendez-vous or invitation or meeting or visio')
               OR m.attachments @> '[{"mimeType":"text/calendar"}]')
          AND ($7::text IS NULL
               OR ($7 = 'awaiting-me' AND m.folder <> 'sent' AND m.thread_id IS NOT NULL AND NOT EXISTS (
                     SELECT 1 FROM mail_messages s WHERE s.thread_id = m.thread_id AND s.connector_id = m.connector_id
                        AND s.folder = 'sent' AND s.received_at > m.received_at))
               OR ($7 = 'awaiting-them' AND m.folder = 'sent' AND m.thread_id IS NOT NULL AND NOT EXISTS (
                     SELECT 1 FROM mail_messages r WHERE r.thread_id = m.thread_id AND r.connector_id = m.connector_id
                        AND r.folder <> 'sent' AND r.received_at > m.received_at)))
        ORDER BY m.received_at DESC
        LIMIT 200`,
      [
        terms,
        plan.period?.from ?? null,
        plan.period?.to ?? null,
        plan.contextId,
        plan.topic === "invoice",
        plan.topic === "meeting",
        plan.reply,
      ],
    )
  ).rows;

  const hits: Hit[] = [];
  const unsure: Hit[] = [];
  for (const r of rows) {
    const recipients = r.to_addresses.map((a) => a.name || a.address).join(", ");
    const hit: Hit = {
      source: "mails",
      id: r.id,
      title:
        plan.reply === "awaiting-them"
          ? `À ${recipients || "destinataire inconnu"} : ${r.subject || "(sans objet)"}`
          : r.subject || "(sans objet)",
      excerpt: excerptOf(r.body_text, plan.terms),
      date: day(r.received_at),
      href: `/mails/${r.id}`,
      detail: r.folder === "sent" ? "Envoyé" : r.from_name || r.from_address,
    };
    if (plan.amount) {
      // Le montant vient du texte du mail, lu par les mêmes règles que la fiche de la facture : sans certitude, à part.
      const amount = findAmountDue(r.body_text);
      if (amount === null) {
        unsure.push({ ...hit, detail: "Montant non précisé dans le mail" });
        continue;
      }
      if ((plan.amount.min !== null && amount < plan.amount.min) || (plan.amount.max !== null && amount > plan.amount.max)) continue;
      hit.detail = `Montant à payer : ${euros(amount)}`;
    }
    hits.push(hit);
  }

  // Vérifier une absence de réponse demande les deux sens : sans mails envoyés relevés, on ne peut rien affirmer.
  let note: string | null = null;
  let status: SourceResult["status"] = "ok";
  if (plan.reply) {
    const sent = await db.query<{ connector_id: string }>(`SELECT DISTINCT connector_id FROM mail_messages WHERE folder = 'sent'`);
    const covered = new Set(sent.rows.map((s) => s.connector_id));
    const blind = new Set(rows.filter((r) => !covered.has(r.connector_id)).map((r) => r.connector_id));
    if (plan.reply === "awaiting-me" && (blind.size || !covered.size)) {
      status = "partial";
      note = "Les mails envoyés de certains comptes ne sont pas relevés : une réponse envoyée de là n'est pas vue.";
    } else {
      note =
        plan.reply === "awaiting-them"
          ? "Aucune réponse trouvée dans les mails relevés : une réponse par un autre canal (téléphone, message) reste possible."
          : "Rapproché avec les mails envoyés relevés du même fil.";
    }
  }
  if (rows.length === 200) {
    status = "partial";
    note = `${note ? `${note} ` : ""}Seuls les 200 mails les plus récents qui correspondent ont été vérifiés.`;
  }
  return {
    source: "mails",
    status,
    note,
    hits: plan.latest ? hits.slice(0, 1) : hits.slice(0, MAX_HITS),
    unsure: unsure.slice(0, MAX_HITS),
  };
}

// ── Messages ────────────────────────────────────────────────────────────────────────────────────

async function searchMessages(db: Queryable, keys: Keyring, plan: Plan): Promise<SourceResult> {
  if (plan.topic === "invoice" || plan.amount)
    return { source: "messages", status: "unavailable", note: "Les montants ne se lisent pas dans les messages.", hits: [], unsure: [] };
  const rows = (
    await db.query<{
      id: string;
      thread_id: string;
      content_encrypted: string;
      direction: "in" | "out";
      sent_at: Date;
      title_encrypted: string | null;
      platform: string;
    }>(
      `SELECT e.id, e.thread_id, e.content_encrypted, e.direction, e.sent_at, t.title_encrypted, a.platform
         FROM message_entries e JOIN message_threads t ON t.id = e.thread_id JOIN message_accounts a ON a.id = t.account_id
        WHERE t.excluded_at IS NULL AND NOT t.private_mode AND e.deleted_at IS NULL
          AND ${periodSql("e.sent_at", "$1", "$2")}
          AND ($3::text IS NULL OR ${inProjectSql("$3")})
        ORDER BY e.sent_at DESC
        LIMIT ${MESSAGE_WINDOW}`,
      [plan.period?.from ?? null, plan.period?.to ?? null, plan.contextId],
    )
  ).rows;
  // L'état d'une conversation se lit sur son tout dernier message, pas seulement dans la fenêtre lue.
  const last = new Map<string, "in" | "out">();
  if (plan.reply) {
    const ids = [...new Set(rows.map((r) => r.thread_id))];
    const found = await db.query<{ thread_id: string; direction: "in" | "out" }>(
      `SELECT DISTINCT ON (thread_id) thread_id, direction FROM message_entries
        WHERE thread_id = ANY($1) AND deleted_at IS NULL ORDER BY thread_id, sort_key DESC`,
      [ids],
    );
    for (const f of found.rows) last.set(f.thread_id, f.direction);
  }
  const seen = new Set<string>();
  const hits: Hit[] = [];
  for (const r of rows) {
    if (seen.has(r.thread_id)) continue;
    const { text } = JSON.parse(decryptField(keys, r.content_encrypted, `message_entries/${r.id}`)) as { text: string };
    const folded = fold(text);
    if (plan.terms.length && !plan.terms.every((t) => folded.includes(t))) continue;
    if (plan.topic === "meeting" && !MEETING.test(folded)) continue;
    if (plan.reply === "awaiting-me" && (r.direction !== "in" || last.get(r.thread_id) !== "in")) continue;
    if (plan.reply === "awaiting-them" && (r.direction !== "out" || last.get(r.thread_id) !== "out")) continue;
    seen.add(r.thread_id);
    const title = r.title_encrypted ? decryptField(keys, r.title_encrypted, `message_threads/${r.thread_id}`) : "Conversation";
    hits.push({
      source: "messages",
      id: r.id,
      title,
      excerpt: excerptOf(text, plan.terms),
      date: day(r.sent_at),
      href: `/messages?fil=${r.thread_id}`,
      detail: `${r.platform}${r.direction === "out" ? " · envoyé" : ""}`,
    });
  }
  const partial = rows.length === MESSAGE_WINDOW;
  return {
    source: "messages",
    status: partial ? "partial" : "ok",
    note: partial
      ? `Seuls les ${MESSAGE_WINDOW.toLocaleString("fr-BE")} messages les plus récents ont été lus (ils sont chiffrés, la recherche se fait en mémoire).`
      : plan.reply
        ? "D'après le dernier message de chaque conversation relevée ; les conversations exclues ou privées ne sont pas lues."
        : null,
    hits: plan.latest ? hits.slice(0, 1) : hits.slice(0, MAX_HITS),
    unsure: [],
  };
}

// ── Contacts ────────────────────────────────────────────────────────────────────────────────────

async function searchContacts(db: Queryable, plan: Plan, contexts: readonly ContextOption[]): Promise<SourceResult> {
  const base = { source: "contacts" as const, unsure: [] as Hit[] };
  const intent = plan.intent;
  if (intent?.kind === "language") {
    // Étape 08B : les langues parlées sont un champ de la fiche. Une fiche où le champ est vide ne dit rien : elle
    // n'est ni comptée ni écartée, et la note donne le nombre de fiches renseignées.
    const rows = (
      await db.query<{ id: string; title: string; languages: string[] }>(
        `SELECT i.id, i.title, p.languages FROM crm_people p JOIN items i ON i.id = p.item_id
          WHERE i.archived_at IS NULL AND p.merged_into IS NULL
            AND EXISTS (SELECT 1 FROM unnest(p.languages) l WHERE f_unaccent(lower(l)) LIKE '%' || f_unaccent(lower($1)) || '%')
          ORDER BY i.title LIMIT 200`,
        [intent.language],
      )
    ).rows;
    // « Parmi les contacts de Tigerstorm » : le même périmètre de projet que l'annuaire.
    const project = plan.contextId ? (contexts.find((c) => c.id === plan.contextId)?.id ?? null) : null;
    const inProject = project ? new Set((await searchDirectory(db, { projects: [project], limit: 5000 })).people.map((p) => p.id)) : null;
    const kept = inProject ? rows.filter((r) => inProject.has(r.id)) : rows;
    const filled = Number(
      (
        await db.query<{ n: string }>(
          `SELECT count(*) AS n FROM crm_people p JOIN items i ON i.id = p.item_id
            WHERE i.archived_at IS NULL AND p.merged_into IS NULL AND cardinality(p.languages) > 0`,
        )
      ).rows[0]!.n,
    );
    return {
      ...base,
      status: filled ? "ok" : "unavailable",
      note: filled
        ? `D'après les langues renseignées sur ${filled} ${filled > 1 ? "fiches" : "fiche"} : une fiche sans langue indiquée n'y est pas.`
        : "Aucune fiche n'indique encore ses langues parlées : SYLAS ne peut pas répondre. Ce n'est pas une absence.",
      hits: kept.slice(0, MAX_HITS).map((r) => ({
        source: "contacts",
        id: r.id,
        title: r.title,
        excerpt: null,
        date: null,
        href: `/contacts/${r.id}`,
        detail: `Parle ${r.languages.join(", ")}`,
      })),
    };
  }
  if (intent?.kind === "skill") {
    // V7 C11 : le motif est toujours dit ; pouvoir aider n'est pas être disponible, et SYLAS ne connaît pas ce dernier point.
    const view = await exploreSkills(db, { q: intent.skill, project: plan.contextId ?? "" });
    const hit = (h: SkillHit): Hit => ({
      source: "contacts",
      id: h.id,
      title: h.name,
      excerpt: null,
      date: h.lastExchange,
      href: `/contacts/${h.id}`,
      detail: `${h.skills.length ? h.skills.map((s) => `${s.label} : ${s.confirmedOn ? `confirmée le ${s.confirmedOn}` : "renseignée"}${s.context ? ` (${s.context})` : ""}`).join(" · ") : `Indice seulement, sa fonction : ${h.jobHint}`} · disponibilité inconnue`,
    });
    return {
      ...base,
      status: view.filled || view.hits.length ? "ok" : "unavailable",
      note: view.filled
        ? `D'après les compétences notées sur ${view.filled} ${view.filled > 1 ? "fiches" : "fiche"} : une fiche sans compétence n'y est pas. La disponibilité n'est jamais connue.`
        : "Aucune fiche n'a encore de compétence notée : ce n'est pas une absence de compétence.",
      hits: view.hits
        .filter((h) => h.skills.length)
        .slice(0, MAX_HITS)
        .map(hit),
      unsure: view.hits
        .filter((h) => !h.skills.length)
        .slice(0, MAX_HITS)
        .map(hit),
    };
  }
  if (intent?.kind === "met") {
    const rows = (
      await db.query<{ id: string; title: string; occurred_at: Date; place: string | null; approximate: boolean }>(
        `SELECT i.id, i.title, e.occurred_at, e.place, e.approximate
           FROM crm_encounters e JOIN crm_encounter_people ep ON ep.encounter_id = e.id JOIN items i ON i.id = ep.person_id
          WHERE i.archived_at IS NULL AND ${periodSql("e.occurred_at", "$1", "$2")}
            AND ($3::text IS NULL OR f_unaccent(lower(coalesce(e.place, ''))) LIKE '%' || f_unaccent(lower($3)) || '%')
            AND ($4::text IS NULL OR e.context_id = $4)
          ORDER BY e.occurred_at DESC LIMIT 200`,
        [plan.period?.from ?? null, plan.period?.to ?? null, intent.place, plan.contextId],
      )
    ).rows;
    return {
      ...base,
      status: "ok",
      note: "D'après les rencontres confirmées dans SYLAS (« Je l'ai croisé », participants d'un événement) : une rencontre non notée n'y est pas.",
      hits: rows.slice(0, MAX_HITS).map((r) => ({
        source: "contacts",
        id: r.id,
        title: r.title,
        excerpt: null,
        date: day(r.occurred_at),
        href: `/contacts/${r.id}`,
        detail: `${r.approximate ? "Croisé vers le " : "Croisé le "}${day(r.occurred_at)}${r.place ? ` · ${r.place}` : ""}`,
      })),
    };
  }
  if (intent?.kind === "organizations") {
    const rows = (
      await db.query<{ id: string; title: string; projects: string[] }>(
        `SELECT i.id, i.title, array_agg(DISTINCT c.label || ' (' || op.relation || ')' ORDER BY c.label || ' (' || op.relation || ')') AS projects
           FROM crm_organization_projects op JOIN items i ON i.id = op.organization_item_id JOIN contexts c ON c.id = op.context_id
          WHERE i.archived_at IS NULL AND op.validation = 'validated'
          GROUP BY i.id, i.title HAVING count(DISTINCT op.context_id) >= $1
          ORDER BY count(DISTINCT op.context_id) DESC, i.title LIMIT 50`,
        [intent.projects],
      )
    ).rows;
    return {
      ...base,
      status: "ok",
      note: "Liens vérifiés entre une organisation et un projet existant ; les liens seulement suggérés ne comptent pas.",
      hits: rows.map((r) => ({
        source: "contacts",
        id: r.id,
        title: r.title,
        excerpt: null,
        date: null,
        href: `/contacts/organisations/${r.id}`,
        detail: r.projects.join(", "),
      })),
    };
  }
  if (intent?.kind === "introduce") {
    const target = (await searchDirectory(db, { q: intent.person, limit: 2 })).people;
    if (!target.length) return { ...base, status: "ok", note: `« ${intent.person} » n'est pas dans le carnet.`, hits: [] };
    if (target.length > 1)
      return { ...base, status: "unavailable", note: `Plusieurs personnes s'appellent « ${intent.person} » : précise laquelle.`, hits: [] };
    const person = target[0]!;
    const rows = (
      await db.query<{ id: string; title: string; why: string }>(
        `SELECT i.id, i.title, 'lien connu : ' || r.kind || coalesce(' (' || r.label || ')', '') AS why
           FROM crm_relationships r JOIN items i ON i.id = CASE WHEN r.person_item_id = $1 THEN r.other_item_id ELSE r.person_item_id END
          WHERE (r.person_item_id = $1 OR r.other_item_id = $1) AND i.archived_at IS NULL
         UNION
         SELECT i.id, i.title, 'lien déclaré : ' || lower(t.label) || CASE WHEN l.ended_on IS NULL THEN '' ELSE ' (terminé)' END
           FROM crm_links l JOIN crm_relation_types t ON t.id = l.type_id
           JOIN items i ON i.id = CASE WHEN l.from_person_id = $1 THEN l.to_person_id ELSE l.from_person_id END
          WHERE (l.from_person_id = $1 OR l.to_person_id = $1) AND l.validation = 'validated' AND i.archived_at IS NULL
         UNION
         SELECT i.id, i.title, 'même organisation (employeur commun, pas forcément une connaissance)'
           FROM item_links a JOIN item_links b ON b.to_item_id = a.to_item_id AND b.relation = 'member_of' AND b.from_item_id <> a.from_item_id
           JOIN items i ON i.id = b.from_item_id
          WHERE a.from_item_id = $1 AND a.relation = 'member_of' AND i.archived_at IS NULL AND i.kind = 'person'
          LIMIT 50`,
        [person.id],
      )
    ).rows;
    return {
      ...base,
      status: "ok",
      note: `Personnes reliées à ${person.displayName} dans le carnet. Qu'elles puissent réellement te présenter reste inconnu.`,
      hits: rows.map((r) => ({
        source: "contacts",
        id: r.id,
        title: r.title,
        excerpt: null,
        date: null,
        href: `/contacts/${r.id}`,
        detail: r.why,
      })),
    };
  }
  if (!plan.terms.length && !plan.contextId) return { ...base, status: "ok", note: null, hits: [] };
  const project = plan.contextId ? (contexts.find((c) => c.id === plan.contextId)?.id ?? null) : null;
  const found = await searchDirectory(db, { q: plan.terms.join(" ") || undefined, projects: project ? [project] : [], limit: MAX_HITS });
  return {
    ...base,
    status: "ok",
    note: null,
    hits: found.people.map((p) => ({
      source: "contacts",
      id: p.id,
      title: p.displayName,
      excerpt: null,
      date: p.lastExchangeAt ? day(p.lastExchangeAt) : null,
      href: `/contacts/${p.id}`,
      detail: [p.jobTitle, p.organization].filter(Boolean).join(" · ") || null,
    })),
  };
}

// ── Documents ───────────────────────────────────────────────────────────────────────────────────

async function searchDocuments(db: Queryable, keys: Keyring, plan: Plan): Promise<SourceResult> {
  // Papiers d'identité et santé : jamais cherchés, jamais comptés.
  const rows = (
    await db.query<{
      id: string;
      title: string;
      title_enc: string | null;
      category: string;
      document_date: string | null;
      created_at: Date;
      correspondent: string | null;
      summary_enc: string | null;
    }>(
      `SELECT d.item_id AS id, i.title, d.title_enc, d.category, d.document_date::text, i.created_at, d.correspondent, x.summary_enc
         FROM documents d JOIN items i ON i.id = d.item_id LEFT JOIN document_insights x ON x.document_item_id = d.item_id
        WHERE i.archived_at IS NULL AND d.category NOT IN ('identite', 'sante')
          AND ($1::text IS NULL OR i.context_id = $1)
          AND (NOT $2 OR d.category = 'facture')
        ORDER BY coalesce(d.document_date, i.created_at::date) DESC LIMIT 1000`,
      [plan.contextId, plan.topic === "invoice"],
    )
  ).rows;
  const hits: Hit[] = [];
  for (const r of rows) {
    const when = r.document_date ?? day(r.created_at);
    if (plan.period && (when < plan.period.from || when >= plan.period.to)) continue;
    const title = r.title_enc ? (openText(keys, r.title_enc, DOCUMENT_CONTEXT.title(r.id)) ?? r.title) : r.title;
    const summary = r.summary_enc ? openText(keys, r.summary_enc, INSIGHT_CONTEXT.summary(r.id)) : null;
    const haystack = fold(`${title} ${r.correspondent ?? ""} ${summary ?? ""}`);
    if (plan.terms.length && !plan.terms.every((t) => haystack.includes(t))) continue;
    hits.push({
      source: "documents",
      id: r.id,
      title,
      excerpt: summary ? excerptOf(summary, plan.terms) : null,
      date: when,
      href: `/documents/${r.id}`,
      detail: r.correspondent,
    });
  }
  const note = plan.amount
    ? "Les montants des documents ne sont pas lus par cette recherche : seuls les mails de facture sont filtrés par montant."
    : rows.length === 1000
      ? "Seuls les 1 000 documents les plus récents ont été lus."
      : null;
  return {
    source: "documents",
    status: plan.amount ? "unavailable" : rows.length === 1000 ? "partial" : "ok",
    note,
    hits: plan.amount ? [] : plan.latest ? hits.slice(0, 1) : hits.slice(0, MAX_HITS),
    unsure: plan.amount ? hits.slice(0, MAX_HITS) : [],
  };
}

// ── Ensemble ────────────────────────────────────────────────────────────────────────────────────

/** La phrase de réponse : ce qui a été trouvé, et ce qui n'a pas pu être vérifié, sans jamais conclure d'un manque. */
export function answerOf(plan: Plan, sources: readonly SourceResult[]): string {
  const found = sources.filter((s) => s.hits.length);
  const blind = sources.filter((s) => s.status === "unavailable" || s.status === "partial");
  const count = (s: SourceResult) => `${s.hits.length}${s.hits.length === MAX_HITS ? "+" : ""} dans ${SOURCE_LABEL[s.source]}`;
  if (!found.length) {
    if (blind.length)
      return `Rien de vérifiable trouvé. ${blind.map((s) => `${SOURCE_LABEL[s.source]} : impossible de tout vérifier`).join(" ; ")}.`;
    return "Aucun résultat dans ce qui a été cherché.";
  }
  const latest = found
    .flatMap((s) => s.hits)
    .filter((h) => h.date)
    .sort((a, b) => (b.date! < a.date! ? -1 : 1))[0];
  const total = found.reduce((n, s) => n + s.hits.length, 0);
  const head =
    plan.latest && latest
      ? `Le plus récent : « ${latest.title} » (${latest.date}).`
      : `${total} résultat${total > 1 ? "s" : ""} : ${found.map(count).join(", ")}.`;
  const unsure = sources.reduce((n, s) => n + s.unsure.length, 0);
  return `${head}${unsure ? ` ${unsure} autre${unsure > 1 ? "s" : ""} à vérifier (montant non précisé).` : ""}${blind.length ? " Certaines sources n'ont pas pu être entièrement vérifiées." : ""}`;
}

export async function runSearch(db: Queryable, keys: Keyring, plan: Plan, contexts: readonly ContextOption[] = []): Promise<SearchAnswer> {
  const sources: SourceResult[] = [];
  for (const source of plan.sources) {
    if (!(await isModuleEnabled(db, MODULE[source]))) {
      sources.push({ source, status: "off", note: "Module coupé : pas cherché.", hits: [], unsure: [] });
      continue;
    }
    if (source === "mails") sources.push(await searchMails(db, plan));
    else if (source === "messages") sources.push(await searchMessages(db, keys, plan));
    else if (source === "contacts") sources.push(await searchContacts(db, plan, contexts));
    else sources.push(await searchDocuments(db, keys, plan));
  }
  return { plan, chips: chips(plan, contexts), answer: answerOf(plan, sources), sources };
}
