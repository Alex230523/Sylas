import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { isModuleEnabled } from "../../lib/modules/settings";
import { addDays, localDate } from "../../lib/time";
import { listEventParticipants } from "../calendar/events";
import { LARGE_EVENT, setParticipation } from "../calendar/participants";
import { ownMailAddresses } from "../mail/participants";
import { normalizePhone } from "./dedupe";
import { matchName, personDisplayName } from "./format";
import { attachMention } from "./identities";
import { decideDuplicate, duplicatePairsToReview } from "./merge";
import { updatePerson } from "./people";
import { readSignature, sameValue } from "./signature";
import type { LabeledValue } from "./vcard";

/**
 * Communication V7, étape 08B : la file « À compléter » (C8) et la qualité du carnet (C12).
 *
 * - La file se CALCULE à partir du carnet, des mails et de l'agenda : rien n'est stocké tant qu'Alex n'a pas
 *   répondu. Seules ses réponses sont gardées (`crm_queue_decisions`), par empreinte de question : une
 *   question traitée ne revient pas sans élément nouveau (une autre valeur, un autre événement).
 * - Une question montre le fait qui la motive, sa source et sa date, la valeur actuelle et la valeur proposée.
 * - Ce que la file écrit dans une fiche est historisé (`crm_field_changes`) et s'annule. Rien n'est envoyé au
 *   contact. Vers iCloud, rien ne part sans la réponse d'Alex : seule une fiche LOCALE se complète toute seule,
 *   et seulement un champ vide, depuis une signature attribuable.
 * - Pas de fiche proposée parce qu'une adresse écrit souvent ; personne n'est archivé pour son silence.
 */

export const QUEUE_KINDS = [
  "met",
  "signature",
  "duplicate",
  "phone",
  "email",
  "name",
  "employer",
  "stale",
  "identity",
  "no_interaction",
  "mention",
] as const;
export type QueueKind = (typeof QUEUE_KINDS)[number];

/** Filtres de la page « À compléter » (C12), dans l'ordre de l'écran. */
export const QUEUE_FILTERS = [
  { id: "questions", label: "Questions récentes", kinds: ["met", "signature"] },
  { id: "doublons", label: "Doublons", kinds: ["duplicate"] },
  { id: "numeros", label: "Numéros incomplets", kinds: ["phone"] },
  { id: "adresses", label: "Adresses mail invalides ou à vérifier", kinds: ["email"] },
  { id: "noms", label: "Noms manquants", kinds: ["name"] },
  { id: "employeurs", label: "Employeurs contradictoires", kinds: ["employer"] },
  { id: "anciennes", label: "Informations anciennes", kinds: ["stale"] },
  { id: "identites", label: "Identités à rapprocher", kinds: ["identity"] },
  { id: "sans-interaction", label: "Aucune interaction connue", kinds: ["no_interaction"] },
  { id: "mentions", label: "Mentions à rattacher", kinds: ["mention"] },
] as const satisfies readonly { id: string; label: string; kinds: readonly QueueKind[] }[];
export type QueueFilter = (typeof QUEUE_FILTERS)[number]["id"];
export const QUEUE_FILTER_IDS = QUEUE_FILTERS.map((f) => f.id) as [QueueFilter, ...QueueFilter[]];

export const PERSON_FIELDS = ["given_name", "family_name", "organization", "job_title", "emails", "phones"] as const;
export type PersonField = (typeof PERSON_FIELDS)[number];
export const FIELD_LABEL: Record<PersonField, string> = {
  given_name: "Prénom",
  family_name: "Nom",
  organization: "Organisation",
  job_title: "Fonction",
  emails: "Adresses mail",
  phones: "Téléphones",
};

export type QueueItem = {
  fingerprint: string;
  kind: QueueKind;
  personId: string | null;
  personName: string | null;
  question: string;
  /** Le fait qui motive la question. */
  reason: string;
  source: { label: string; href: string | null; date: string | null };
  current: string | null;
  proposed: string | null;
  /** Libellé du bouton Confirmer ; null s'il n'y a rien à confirmer ici (le doublon s'examine ailleurs). */
  confirmLabel: string | null;
  /** Ce que « Corriger » demande : une valeur, un choix parmi des fiches, ou rien. */
  correct: "text" | "choice" | null;
  correctLabel: string;
  choices: { id: string; label: string }[];
  /** Où regarder de plus près. */
  href: string | null;
  at: string;
  /** Ce que l'application écrit si Alex confirme ou corrige (identifiants seulement). */
  target: Target;
};

type Target =
  | { kind: "met"; eventId: string; occurrenceStart: string }
  | { kind: "signature"; mailId: string; mailDate: string; values: Partial<Record<"job_title" | "organization", string>> }
  | { kind: "duplicate"; a: string; b: string }
  | { kind: "entry"; field: "phones" | "emails"; index: number; value: string }
  | { kind: "name"; mailId: string | null }
  | { kind: "employer"; affiliationOrg: string }
  | { kind: "stale"; field: "job_title" | "organization" }
  | { kind: "identity"; identityId: string }
  | { kind: "none" }
  | { kind: "mention"; mentionId: string };

type PersonRow = {
  item_id: string;
  title: string;
  given_name: string | null;
  family_name: string | null;
  organization: string | null;
  job_title: string | null;
  emails: LabeledValue[];
  phones: LabeledValue[];
  sync_state: string;
  last_interaction_at: Date | null;
  updated_at: Date;
  created_at: Date;
};

const RECENT_MEETING_DAYS = 14;
const RECENT_MAIL_DAYS = 60;
const STALE_MONTHS = 24;
const QUIET_DAYS = 30;
const SNOOZE_DAYS = 7;

const iso = (d: Date) => d.toISOString();
const dateLabel = (d: Date) =>
  new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Brussels" }).format(d);
const fp = (kind: QueueKind, personId: string | null, ...rest: string[]) => [kind, personId ?? "-", ...rest].join(":").slice(0, 400);

/** Fautes de frappe courantes dans un domaine de messagerie : l'adresse est proposée, jamais corrigée seule. */
const DOMAIN_TYPOS: Record<string, string> = {
  "gmial.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.con": "gmail.com",
  "gamil.com": "gmail.com",
  "hotmial.com": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "outlok.com": "outlook.com",
  "outlook.con": "outlook.com",
  "yahooo.com": "yahoo.com",
  "yaho.com": "yahoo.com",
  "icloud.con": "icloud.com",
};
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;

/** Une adresse à vérifier : la raison, et la correction probable quand il y en a une. */
export function emailProblem(value: string): { reason: string; proposed: string | null } | null {
  const email = value.trim().toLowerCase();
  if (!EMAIL_SHAPE.test(email)) return { reason: "Cette adresse n'a pas la forme d'une adresse mail.", proposed: null };
  const at = email.lastIndexOf("@");
  const domain = email.slice(at + 1);
  const fixed = DOMAIN_TYPOS[domain] ?? (domain.endsWith(".con") ? `${domain.slice(0, -4)}.com` : null);
  if (fixed) return { reason: `Le domaine « ${domain} » ressemble à une faute de frappe.`, proposed: `${email.slice(0, at)}@${fixed}` };
  return null;
}

/** Couper un nom écrit d'une traite (« Jeanne Exemple ») en prénom et nom. */
export function splitName(value: string): { givenName: string; familyName: string | null } {
  const words = value.trim().replace(/\s+/g, " ").split(" ");
  return { givenName: words[0]!, familyName: words.length > 1 ? words.slice(1).join(" ") : null };
}

// ── Lecture des candidats ─────────────────────────────────────────────────────────────────────

async function loadPeople(db: Queryable, personId?: string): Promise<PersonRow[]> {
  const rows = await db.query<PersonRow>(
    `SELECT p.item_id, i.title, p.given_name, p.family_name, p.organization, p.job_title, p.emails, p.phones, p.sync_state,
            p.last_interaction_at, i.updated_at, i.created_at
       FROM crm_people p JOIN items i ON i.id = p.item_id
      WHERE i.archived_at IS NULL AND p.merged_into IS NULL AND p.sync_state <> 'pending_delete'
        AND ($1::uuid IS NULL OR p.item_id = $1)`,
    [personId ?? null],
  );
  return rows.rows;
}

const nameOf = (p: PersonRow) => p.title || personDisplayName({ givenName: p.given_name, familyName: p.family_name, emails: p.emails });

function base(
  kind: QueueKind,
  p: PersonRow | null,
  at: Date,
): Pick<QueueItem, "kind" | "personId" | "personName" | "href" | "at" | "choices"> {
  return {
    kind,
    personId: p?.item_id ?? null,
    personName: p ? nameOf(p) : null,
    href: p ? `/contacts/${p.item_id}` : null,
    at: iso(at),
    choices: [],
  };
}

async function metCandidates(db: Queryable, people: Map<string, PersonRow>, now: Date): Promise<QueueItem[]> {
  const from = new Date(now.getTime() - RECENT_MEETING_DAYS * 86_400_000);
  const occurrences = (await listEventParticipants(db, from, now)).filter((o) => o.start <= now && o.emails.length <= LARGE_EVENT);
  if (!occurrences.length) return [];
  const own = new Set(await ownMailAddresses(db));
  const allEmails = [...new Set(occurrences.flatMap((o) => o.emails.map((e) => e.toLowerCase())))].filter((e) => !own.has(e));
  const byEmail = new Map<string, string>();
  for (const r of (
    await db.query<{ email: string; person_item_id: string }>(
      `SELECT email, person_item_id FROM crm_emails WHERE email = ANY($1::text[])`,
      [allEmails],
    )
  ).rows)
    byEmail.set(r.email, r.person_item_id);
  const eventIds = [...new Set(occurrences.map((o) => o.eventItemId))];
  const titles = new Map(
    (await db.query<{ id: string; title: string }>(`SELECT id, title FROM items WHERE id = ANY($1::uuid[])`, [eventIds])).rows.map((r) => [
      r.id,
      r.title,
    ]),
  );
  // Déjà répondu sur l'événement lui-même (présence à distance, absence, rencontre notée) : pas de question.
  const settled = new Set(
    (
      await db.query<{ event_item_id: string; occurrence_start: Date; person_item_id: string }>(
        `SELECT event_item_id, occurrence_start, person_item_id FROM calendar_participants
          WHERE event_item_id = ANY($1::uuid[]) AND person_item_id IS NOT NULL AND (met <> 'unknown' OR presence IN ('remote', 'absent'))`,
        [eventIds],
      )
    ).rows.map((r) => `${r.event_item_id}|${r.occurrence_start.getTime()}|${r.person_item_id}`),
  );
  const out: QueueItem[] = [];
  for (const o of occurrences) {
    const title = titles.get(o.eventItemId) ?? "un rendez-vous";
    for (const personId of new Set(o.emails.map((e) => byEmail.get(e.toLowerCase())).filter((x): x is string => Boolean(x)))) {
      const p = people.get(personId);
      if (!p || settled.has(`${o.eventItemId}|${o.start.getTime()}|${personId}`)) continue;
      out.push({
        ...base("met", p, o.start),
        fingerprint: fp("met", personId, o.eventItemId, String(o.start.getTime())),
        question: "Tu avais invité cette personne. L'as-tu croisée sur place ?",
        reason: `Invitée à « ${title} » le ${dateLabel(o.start)}.`,
        source: { label: `Agenda · ${dateLabel(o.start)}`, href: `/agenda?evenement=${o.eventItemId}`, date: localDate(o.start) },
        current: null,
        proposed: null,
        confirmLabel: "Oui, croisée",
        correct: null,
        correctLabel: "Non",
        target: { kind: "met", eventId: o.eventItemId, occurrenceStart: iso(o.start) },
      });
    }
  }
  return out;
}

async function signatureCandidates(db: Queryable, people: Map<string, PersonRow>, now: Date): Promise<QueueItem[]> {
  const named = [...people.values()].filter((p) => p.given_name?.trim() && p.family_name?.trim());
  if (!named.length) return [];
  const rows = await db.query<{ person_item_id: string; item_id: string; received_at: Date; body: string }>(
    `SELECT person_item_id, item_id, received_at, body FROM (
       SELECT e.person_item_id, m.item_id, m.received_at, left(m.body_text, 100000) AS body,
              row_number() OVER (PARTITION BY e.person_item_id ORDER BY m.received_at DESC) AS rank
         FROM crm_emails e
         JOIN mail_messages m ON lower(m.from_address) = e.email
         JOIN items i ON i.id = m.item_id
        WHERE e.person_item_id = ANY($1::uuid[]) AND m.folder NOT IN ('sent', 'drafts', 'spam', 'trash')
          AND m.body_text IS NOT NULL AND m.received_at >= $2 AND NOT m.is_bulk AND i.archived_at IS NULL
     ) recent WHERE rank <= 3 ORDER BY received_at DESC`,
    [named.map((p) => p.item_id), new Date(now.getTime() - RECENT_MAIL_DAYS * 86_400_000)],
  );
  const seen = new Set<string>();
  const out: QueueItem[] = [];
  for (const r of rows.rows) {
    // La signature la plus récente qui se lit fait foi pour cette personne.
    if (seen.has(r.person_item_id)) continue;
    const p = people.get(r.person_item_id)!;
    const reading = readSignature(r.body, { givenName: p.given_name, familyName: p.family_name });
    if (!reading) continue;
    seen.add(r.person_item_id);
    const values: Partial<Record<"job_title" | "organization", string>> = {};
    if (reading.jobTitle && !sameValue(reading.jobTitle, p.job_title)) values.job_title = reading.jobTitle;
    if (reading.organization && !sameValue(reading.organization, p.organization)) values.organization = reading.organization;
    if (!values.job_title && !values.organization) continue;
    const fills = (!values.job_title || !p.job_title) && (!values.organization || !p.organization);
    const shown = [reading.jobTitle, reading.organization].filter(Boolean).join(" · ");
    const current = [p.job_title, p.organization].filter(Boolean).join(" · ") || null;
    out.push({
      ...base("signature", p, r.received_at),
      fingerprint: fp("signature", p.item_id, matchName(values.job_title ?? ""), matchName(values.organization ?? "")),
      question: fills
        ? "Cette signature indique une fonction. L'ajouter à la fiche ?"
        : "Cette signature indique une nouvelle fonction. Est-elle toujours actuelle ?",
      reason: `Signature de son mail du ${dateLabel(r.received_at)} : « ${shown} ».`,
      source: { label: `Mail du ${dateLabel(r.received_at)}`, href: `/mails/${r.item_id}`, date: localDate(r.received_at) },
      current,
      proposed: [values.job_title ?? p.job_title, values.organization ?? p.organization].filter(Boolean).join(" · "),
      confirmLabel: fills ? "Ajouter" : "Oui, mettre à jour",
      correct: "text",
      correctLabel: values.job_title ? "Corriger la fonction" : "Corriger l'organisation",
      target: { kind: "signature", mailId: r.item_id, mailDate: localDate(r.received_at), values },
    });
  }
  return out;
}

async function nameProposals(db: Queryable, ids: string[]): Promise<Map<string, { name: string; mailId: string; at: Date }>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ person_item_id: string; from_name: string; item_id: string; received_at: Date }>(
    `SELECT DISTINCT ON (e.person_item_id) e.person_item_id, m.from_name, m.item_id, m.received_at
       FROM crm_emails e JOIN mail_messages m ON lower(m.from_address) = e.email
      WHERE e.person_item_id = ANY($1::uuid[]) AND m.folder <> 'sent' AND m.from_name IS NOT NULL
        AND m.from_name NOT LIKE '%@%' AND length(trim(m.from_name)) BETWEEN 3 AND 120 AND NOT m.is_bulk
      ORDER BY e.person_item_id, m.received_at DESC`,
    [ids],
  );
  return new Map(
    rows.rows
      // Un nom d'expéditeur d'un seul mot (« Facturation », « Jeanne ») ne suffit pas à nommer une fiche.
      .filter((r) => r.from_name.trim().split(/\s+/).length >= 2)
      .map((r) => [r.person_item_id, { name: r.from_name.trim().replace(/\s+/g, " "), mailId: r.item_id, at: r.received_at }]),
  );
}

async function qualityCandidates(db: Queryable, people: PersonRow[], now: Date, personId?: string): Promise<QueueItem[]> {
  const out: QueueItem[] = [];
  const nameless = people.filter((p) => !p.given_name?.trim() && !p.family_name?.trim());
  const named = await nameProposals(
    db,
    nameless.map((p) => p.item_id),
  );
  for (const p of people) {
    p.phones.forEach((phone, index) => {
      if (normalizePhone(phone.value) !== null) return;
      out.push({
        ...base("phone", p, p.updated_at),
        fingerprint: fp("phone", p.item_id, phone.value.replace(/\D/g, "")),
        question: "Ce numéro est-il complet ?",
        reason: `« ${phone.value} » est trop court pour être appelé depuis l'étranger.`,
        source: { label: p.sync_state === "local" ? "Fiche SYLAS" : "Contacts iCloud", href: null, date: localDate(p.updated_at) },
        current: phone.value,
        proposed: null,
        confirmLabel: "Il est juste",
        correct: "text",
        correctLabel: "Corriger le numéro",
        target: { kind: "entry", field: "phones", index, value: phone.value },
      });
    });
    p.emails.forEach((email, index) => {
      const problem = emailProblem(email.value);
      if (!problem) return;
      out.push({
        ...base("email", p, p.updated_at),
        fingerprint: fp("email", p.item_id, email.value.trim().toLowerCase()),
        question: "Cette adresse mail est-elle juste ?",
        reason: problem.reason,
        source: { label: p.sync_state === "local" ? "Fiche SYLAS" : "Contacts iCloud", href: null, date: localDate(p.updated_at) },
        current: email.value,
        proposed: problem.proposed,
        confirmLabel: problem.proposed ? "Remplacer" : "Elle est juste",
        correct: "text",
        correctLabel: "Corriger l'adresse",
        target: { kind: "entry", field: "emails", index, value: email.value },
      });
    });
    if (!p.given_name?.trim() && !p.family_name?.trim()) {
      const proposal = named.get(p.item_id) ?? null;
      out.push({
        ...base("name", p, proposal?.at ?? p.updated_at),
        fingerprint: fp("name", p.item_id, matchName(proposal?.name ?? "")),
        question: "Quel est le nom de cette personne ?",
        reason: proposal
          ? `La fiche n'a pas de nom ; ses mails sont signés « ${proposal.name} » dans l'en-tête.`
          : "La fiche n'a ni prénom ni nom.",
        source: proposal
          ? { label: `Mail du ${dateLabel(proposal.at)}`, href: `/mails/${proposal.mailId}`, date: localDate(proposal.at) }
          : { label: "Fiche", href: null, date: localDate(p.updated_at) },
        current: null,
        proposed: proposal?.name ?? null,
        confirmLabel: proposal ? "Utiliser ce nom" : null,
        correct: "text",
        correctLabel: "Indiquer le nom",
        target: { kind: "name", mailId: proposal?.mailId ?? null },
      });
    }
    const field = p.job_title ? "job_title" : p.organization ? "organization" : null;
    if (field && p.updated_at.getTime() < now.getTime() - STALE_MONTHS * 30.44 * 86_400_000) {
      const value = (field === "job_title" ? p.job_title : p.organization)!;
      out.push({
        ...base("stale", p, p.updated_at),
        fingerprint: fp("stale", p.item_id, field, matchName(value)),
        question: `${FIELD_LABEL[field]} toujours actuelle ?`,
        reason: `« ${value} » n'a pas été revu depuis le ${dateLabel(p.updated_at)}.`,
        source: { label: "Dernière modification de la fiche", href: null, date: localDate(p.updated_at) },
        current: value,
        proposed: null,
        confirmLabel: "Toujours actuelle",
        correct: "text",
        correctLabel: `Corriger la ${FIELD_LABEL[field].toLowerCase()}`,
        target: { kind: "stale", field },
      });
    }
  }

  const ids = people.map((p) => p.item_id);
  const byId = new Map(people.map((p) => [p.item_id, p]));
  // Employeurs contradictoires : la fiche nomme une organisation, les affiliations en cours en nomment une autre.
  const affiliations = await db.query<{ person_item_id: string; name: string; observed_at: Date }>(
    `SELECT a.person_item_id, i.title AS name, a.observed_at
       FROM crm_affiliations a JOIN items i ON i.id = a.organization_item_id
      WHERE a.person_item_id = ANY($1::uuid[]) AND a.status = 'current' AND a.validation = 'validated'
      ORDER BY a.observed_at DESC`,
    [ids],
  );
  const byPerson = new Map<string, { name: string; observed_at: Date }[]>();
  for (const a of affiliations.rows) byPerson.set(a.person_item_id, [...(byPerson.get(a.person_item_id) ?? []), a]);
  for (const [pid, list] of byPerson) {
    const p = byId.get(pid)!;
    if (!p.organization?.trim() || list.some((a) => sameValue(a.name, p.organization))) continue;
    const latest = list[0]!;
    out.push({
      ...base("employer", p, latest.observed_at),
      fingerprint: fp("employer", pid, matchName(p.organization), matchName(latest.name)),
      question: "Quel est son employeur actuel ?",
      reason: `La fiche indique « ${p.organization} », une affiliation en cours indique « ${latest.name} ».`,
      source: {
        label: `Affiliation notée le ${dateLabel(latest.observed_at)}`,
        href: `/contacts/${pid}`,
        date: localDate(latest.observed_at),
      },
      current: p.organization,
      proposed: latest.name,
      confirmLabel: `Garder « ${latest.name} »`,
      correct: "text",
      correctLabel: "Indiquer l'employeur",
      target: { kind: "employer", affiliationOrg: latest.name },
    });
  }

  const identities = await db.query<{
    id: string;
    person_item_id: string;
    platform: string;
    value: string;
    source: string;
    observed_at: Date;
  }>(
    `SELECT id, person_item_id, platform, value, source, observed_at FROM crm_identities
      WHERE person_item_id = ANY($1::uuid[]) AND validation = 'suggested'`,
    [ids],
  );
  for (const r of identities.rows) {
    const p = byId.get(r.person_item_id)!;
    out.push({
      ...base("identity", p, r.observed_at),
      fingerprint: fp("identity", p.item_id, r.id),
      question: "Ce profil est-il bien le sien ?",
      reason: `Profil ${r.platform} « ${r.value} » proposé (source : ${r.source}).`,
      source: { label: `Proposé le ${dateLabel(r.observed_at)}`, href: null, date: localDate(r.observed_at) },
      current: null,
      proposed: r.value,
      confirmLabel: "Oui, c'est elle",
      correct: null,
      correctLabel: "Non",
      target: { kind: "identity", identityId: r.id },
    });
  }

  // Aucune interaction connue : une question, jamais un archivage.
  const quiet = await db.query<{ item_id: string }>(
    `SELECT p.item_id FROM crm_people p
      WHERE p.item_id = ANY($1::uuid[]) AND p.last_interaction_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM crm_interactions x WHERE x.person_item_id = p.item_id)
        AND NOT EXISTS (SELECT 1 FROM crm_encounter_people e WHERE e.person_id = p.item_id)
        AND NOT EXISTS (SELECT 1 FROM calendar_participants c WHERE c.person_item_id = p.item_id AND c.met = 'met')`,
    [ids],
  );
  for (const r of quiet.rows) {
    const p = byId.get(r.item_id)!;
    if (p.created_at.getTime() > now.getTime() - QUIET_DAYS * 86_400_000) continue;
    out.push({
      ...base("no_interaction", p, p.created_at),
      fingerprint: fp("no_interaction", p.item_id),
      question: "Te souviens-tu d'où tu connais cette personne ?",
      reason: "Aucun mail, message, rendez-vous ni rencontre connu avec elle.",
      source: { label: `Fiche créée le ${dateLabel(p.created_at)}`, href: null, date: localDate(p.created_at) },
      current: null,
      proposed: null,
      confirmLabel: "Oui, je la connais",
      correct: null,
      correctLabel: "",
      target: { kind: "none" },
    });
  }

  if (!personId) {
    const mentions = await db.query<{ id: string; label: string; created_at: Date }>(
      `SELECT id, label, created_at FROM crm_mentions WHERE person_item_id IS NULL ORDER BY created_at DESC LIMIT 200`,
    );
    for (const m of mentions.rows) {
      const words = matchName(m.label).split(" ").filter(Boolean);
      const choices = people
        .filter((p) => {
          const name = ` ${matchName(nameOf(p))} `;
          return words.every((w) => name.includes(` ${w} `));
        })
        .slice(0, 5)
        .map((p) => ({ id: p.item_id, label: nameOf(p) }));
      out.push({
        ...base("mention", null, m.created_at),
        personName: m.label,
        fingerprint: fp("mention", null, m.id),
        question: choices.length ? "Cette mention désigne-t-elle cette fiche ?" : "À quelle fiche rattacher cette mention ?",
        reason: choices.length
          ? `« ${m.label} » est noté sans fiche ; ${choices.length === 1 ? "une fiche porte ce nom" : `${choices.length} fiches portent ce nom`}.`
          : `« ${m.label} » est noté sans fiche, et aucune fiche ne porte ce nom.`,
        source: { label: `Mention notée le ${dateLabel(m.created_at)}`, href: null, date: localDate(m.created_at) },
        current: null,
        proposed: choices[0]?.label ?? null,
        confirmLabel: choices.length ? `Rattacher à ${choices[0]!.label}` : null,
        correct: choices.length > 1 ? "choice" : null,
        correctLabel: choices.length > 1 ? "Choisir une autre fiche" : "",
        choices,
        target: { kind: "mention", mentionId: m.id },
      });
    }
  }

  const pairs = await duplicatePairsToReview(db, localDate(now));
  for (const pair of pairs) {
    if (personId && pair.a !== personId && pair.b !== personId) continue;
    const a = byId.get(pair.a) ?? null;
    const b = (await loadPeopleCached(db, byId, pair.b)) ?? null;
    if (!a || !b) continue;
    out.push({
      ...base("duplicate", a, a.updated_at),
      fingerprint: fp("duplicate", pair.a, pair.b),
      question: "Ces deux fiches désignent-elles la même personne ?",
      reason: `« ${nameOf(a)} » et « ${nameOf(b)} » : ${pair.hints.map(hintLabel).join(", ")}.`,
      source: { label: pair.strength === "strong" ? "Indices forts" : "À vérifier", href: null, date: null },
      current: null,
      proposed: null,
      confirmLabel: null,
      correct: null,
      correctLabel: "",
      href: `/contacts/doublons?a=${pair.a}&b=${pair.b}`,
      target: { kind: "duplicate", a: pair.a, b: pair.b },
    });
  }
  return out;
}

async function loadPeopleCached(db: Queryable, byId: Map<string, PersonRow>, id: string) {
  return byId.get(id) ?? (await loadPeople(db, id))[0];
}

function hintLabel(h: { kind: string }): string {
  switch (h.kind) {
    case "email":
      return "même adresse mail";
    case "phone":
      return "même numéro";
    case "name":
      return "noms proches";
    case "shared_phone":
      return "numéro partagé";
    case "birthday_same":
      return "même anniversaire";
    default:
      return "anniversaires différents";
  }
}

type Decision = { fingerprint: string; kind: string; person_id: string | null; decision: string; until: string | null };

async function loadDecisions(db: Queryable) {
  const rows = await db.query<Decision>(`SELECT fingerprint, kind, person_id, decision, until::text AS until FROM crm_queue_decisions`);
  return rows.rows;
}

function visible(items: QueueItem[], decisions: Decision[], today: string): QueueItem[] {
  const byFingerprint = new Map(decisions.map((d) => [d.fingerprint, d]));
  const never = new Set(decisions.filter((d) => d.decision === "never" && d.person_id).map((d) => `${d.kind}|${d.person_id}`));
  return items.filter((item) => {
    if (item.personId && never.has(`${item.kind}|${item.personId}`)) return false;
    const d = byFingerprint.get(item.fingerprint);
    if (!d) return true;
    return d.decision === "later" && d.until !== null && d.until <= today;
  });
}

const ORDER = new Map(QUEUE_KINDS.map((k, i) => [k, i]));
const isQuestion = (k: QueueKind) => k === "met" || k === "signature";

async function collect(db: Queryable, now: Date, personId?: string, questionsOnly = false): Promise<QueueItem[]> {
  const peopleRows = await loadPeople(db, personId);
  const people = new Map(peopleRows.map((p) => [p.item_id, p]));
  // Un module coupé n'est pas lu : ni ses mails, ni son agenda.
  const [mailsOn, agendaOn] = await Promise.all([isModuleEnabled(db, "mails"), isModuleEnabled(db, "agenda")]);
  const [met, signature, quality] = await Promise.all([
    agendaOn ? metCandidates(db, people, now) : Promise.resolve([]),
    mailsOn ? signatureCandidates(db, people, now) : Promise.resolve([]),
    questionsOnly ? Promise.resolve([]) : qualityCandidates(db, peopleRows, now, personId),
  ]);
  // Le contexte récent passe d'abord : les questions du jour, puis le reste par date, du plus récent au plus ancien.
  return [...met, ...signature, ...quality].sort(
    (x, y) =>
      Number(isQuestion(y.kind)) - Number(isQuestion(x.kind)) || y.at.localeCompare(x.at) || ORDER.get(x.kind)! - ORDER.get(y.kind)!,
  );
}

export type QueueView = { items: QueueItem[]; counts: Record<QueueFilter, number>; total: number };

/**
 * La file, filtrée, avec le nombre de questions de chaque filtre. `personId` : seulement celles d'une fiche.
 * `questionsOnly` (Aujourd'hui) : seulement les questions du contexte récent, sans calculer la qualité du carnet.
 */
export async function listQueue(
  db: Queryable,
  options: { filter?: QueueFilter; personId?: string; limit?: number; questionsOnly?: boolean } = {},
  now = new Date(),
): Promise<QueueView> {
  const all = visible(await collect(db, now, options.personId, options.questionsOnly), await loadDecisions(db), localDate(now));
  const counts = Object.fromEntries(
    QUEUE_FILTERS.map((f) => [f.id, all.filter((i) => (f.kinds as readonly QueueKind[]).includes(i.kind)).length]),
  ) as Record<QueueFilter, number>;
  const filter = QUEUE_FILTERS.find((f) => f.id === options.filter);
  const items = filter ? all.filter((i) => (filter.kinds as readonly QueueKind[]).includes(i.kind)) : all;
  return { items: items.slice(0, options.limit ?? 100), counts, total: all.length };
}

// ── Réponses ─────────────────────────────────────────────────────────────────────────────────

export const queueDecisionSchema = z.strictObject({
  fingerprint: z.string().min(3).max(400),
  decision: z.enum(["confirm", "correct", "unknown", "later", "never"]),
  value: z.string().trim().min(1).max(320).optional(),
  choiceId: z.uuid().optional(),
});

const STORED: Record<z.infer<typeof queueDecisionSchema>["decision"], "confirmed" | "corrected" | "unknown" | "later" | "never"> = {
  confirm: "confirmed",
  correct: "corrected",
  unknown: "unknown",
  later: "later",
  never: "never",
};

/**
 * Répondre à une question. La question est recalculée côté serveur (la valeur proposée n'est jamais reprise du
 * navigateur) ; une question qui n'est plus d'actualité est refusée. Confirmer ou corriger écrit dans la fiche
 * avec un historique annulable ; Je ne sais pas, Plus tard et Ne plus demander n'écrivent rien dans la fiche.
 */
export async function decideQueueItem(db: Queryable, input: z.input<typeof queueDecisionSchema>, actor: Actor, now = new Date()) {
  const data = queueDecisionSchema.parse(input);
  const personPart = data.fingerprint.split(":")[1];
  const personId = personPart && personPart !== "-" && z.uuid().safeParse(personPart).success ? personPart : undefined;
  const today = localDate(now);
  const item = visible(await collect(db, now, personId), await loadDecisions(db), today).find((i) => i.fingerprint === data.fingerprint);
  if (!item) throw new AppError("NOT_FOUND", "Cette question n'est plus d'actualité.");

  if (item.target.kind === "duplicate") {
    // Un doublon se fusionne champ par champ dans l'écran des doublons ; ici, on ne fait que le reporter ou l'écarter.
    if (data.decision === "confirm" || data.decision === "correct")
      throw new AppError("INVALID_INPUT", "Compare les deux fiches dans l'écran des doublons pour les fusionner.");
    await decideDuplicate(
      db,
      { a: item.target.a, b: item.target.b, decision: data.decision === "never" ? "ignored" : "postponed" },
      actor,
      today,
    );
    return { decision: data.decision, changes: 0, changeIds: [] as string[] };
  }

  return withTransaction(db, async (client) => {
    let changes = 0;
    if (data.decision === "confirm") {
      if (!item.confirmLabel) throw new AppError("INVALID_INPUT", "Rien à confirmer ici : choisis une autre réponse.");
      changes = await applyConfirm(client, item, actor);
    } else if (data.decision === "correct") {
      changes = await applyCorrect(client, item, data, actor);
    }
    await client.query(
      `INSERT INTO crm_queue_decisions (fingerprint, kind, person_id, decision, until) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (fingerprint) DO UPDATE SET decision = EXCLUDED.decision, until = EXCLUDED.until, decided_at = now()`,
      [item.fingerprint, item.kind, item.personId, STORED[data.decision], data.decision === "later" ? addDays(today, SNOOZE_DAYS) : null],
    );
    await emitEvent(client, { type: "crm.queue_decided", actor, payload: { kind: item.kind, decision: STORED[data.decision], changes } });
    // now() est figé pour la transaction : ce sont exactement les lignes d'historique écrites par cette réponse.
    const changeIds = item.personId
      ? (
          await client.query<{ id: string }>(`SELECT id FROM crm_field_changes WHERE person_id = $1 AND created_at = now()`, [
            item.personId,
          ])
        ).rows.map((r) => r.id)
      : [];
    return { decision: data.decision, changes, changeIds };
  });
}

async function applyConfirm(client: PoolClient, item: QueueItem, actor: Actor): Promise<number> {
  const t = item.target;
  const pid = item.personId!;
  switch (t.kind) {
    case "met":
      await setParticipation(
        client,
        { eventId: t.eventId, occurrenceStart: t.occurrenceStart, personId: pid, presence: "onsite", met: "met" },
        actor,
      );
      return 0;
    case "signature":
      return writeFields(
        client,
        pid,
        t.values,
        { source: "mail", sourceItemId: t.mailId, sourceDate: t.mailDate, origin: "confirmed" },
        actor,
      );
    case "entry":
      if (!item.proposed) return 0;
      return replaceEntry(client, pid, t, item.proposed, "confirmed", actor);
    case "name": {
      const { givenName, familyName } = splitName(item.proposed!);
      return writeFields(
        client,
        pid,
        { given_name: givenName, ...(familyName ? { family_name: familyName } : {}) },
        { source: "mail", sourceItemId: t.mailId, sourceDate: null, origin: "confirmed" },
        actor,
      );
    }
    case "employer":
      return writeFields(
        client,
        pid,
        { organization: t.affiliationOrg },
        { source: "affiliation", sourceItemId: null, sourceDate: null, origin: "confirmed" },
        actor,
      );
    case "identity":
      await setIdentityValidation(client, t.identityId, "validated", actor);
      return 0;
    case "mention":
      await attachMention(client, { mentionId: t.mentionId, personId: item.choices[0]!.id }, actor);
      return 0;
    default:
      return 0;
  }
}

async function applyCorrect(client: PoolClient, item: QueueItem, data: z.infer<typeof queueDecisionSchema>, actor: Actor): Promise<number> {
  const t = item.target;
  const pid = item.personId!;
  const source = { source: "queue" as const, sourceItemId: null, sourceDate: null, origin: "corrected" as const };
  if (t.kind === "met") {
    await setParticipation(client, { eventId: t.eventId, occurrenceStart: t.occurrenceStart, personId: pid, met: "not_met" }, actor);
    return 0;
  }
  if (t.kind === "identity") {
    await setIdentityValidation(client, t.identityId, "rejected", actor);
    return 0;
  }
  if (t.kind === "mention") {
    const choice = item.choices.find((c) => c.id === data.choiceId);
    if (!choice) throw new AppError("INVALID_INPUT", "Choisis une des fiches proposées.");
    await attachMention(client, { mentionId: t.mentionId, personId: choice.id }, actor);
    return 0;
  }
  if (item.correct !== "text") throw new AppError("INVALID_INPUT", "Cette question ne se corrige pas ici.");
  const value = data.value;
  if (!value) throw new AppError("INVALID_INPUT", "Indique la bonne valeur.");
  switch (t.kind) {
    case "signature":
      return writeFields(client, pid, t.values.job_title ? { job_title: value } : { organization: value }, source, actor);
    case "entry":
      if (t.field === "phones" && normalizePhone(value) === null) throw new AppError("INVALID_INPUT", "Ce numéro est encore incomplet.");
      if (t.field === "emails" && !EMAIL_SHAPE.test(value.toLowerCase()))
        throw new AppError("INVALID_INPUT", "Cette adresse n'a pas la forme d'une adresse mail.");
      return replaceEntry(client, pid, t, value, "corrected", actor);
    case "name": {
      const { givenName, familyName } = splitName(value);
      return writeFields(client, pid, { given_name: givenName, ...(familyName ? { family_name: familyName } : {}) }, source, actor);
    }
    case "employer":
      return writeFields(client, pid, { organization: value }, source, actor);
    case "stale":
      return writeFields(client, pid, { [t.field]: value }, source, actor);
    default:
      throw new AppError("INVALID_INPUT", "Cette question ne se corrige pas ici.");
  }
}

async function setIdentityValidation(client: PoolClient, id: string, validation: "validated" | "rejected", actor: Actor) {
  const done = await client.query(`UPDATE crm_identities SET validation = $2 WHERE id = $1 AND validation = 'suggested'`, [id, validation]);
  if (!done.rowCount) throw new AppError("CONFLICT", "Ce profil a déjà été examiné.");
  await emitEvent(client, { type: "crm.identity_changed", actor, payload: { entity: "identity", action: "updated" } });
}

// ── Écriture historisée et annulation ────────────────────────────────────────────────────────

type ChangeSource = {
  source: "mail" | "affiliation" | "queue";
  sourceItemId: string | null;
  sourceDate: string | null;
  origin: "auto" | "confirmed" | "corrected";
};

const PATCH_KEY = {
  given_name: "givenName",
  family_name: "familyName",
  organization: "organization",
  job_title: "jobTitle",
  emails: "emails",
  phones: "phones",
} as const satisfies Record<PersonField, string>;

async function currentValues(client: Queryable, personId: string) {
  const row = (
    await client.query<{
      given_name: string | null;
      family_name: string | null;
      organization: string | null;
      job_title: string | null;
      emails: LabeledValue[];
      phones: LabeledValue[];
    }>(`SELECT given_name, family_name, organization, job_title, emails, phones FROM crm_people WHERE item_id = $1 FOR UPDATE`, [personId])
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "Fiche introuvable.");
  return row;
}

const serialize = (value: unknown): string | null =>
  value === null || value === undefined || value === "" ? null : typeof value === "string" ? value : JSON.stringify(value);

/**
 * Écrire des champs d'une fiche par la même porte que l'écran de la fiche (`updatePerson` : une fiche iCloud part
 * dans la boîte d'envoi CardDAV, puisqu'Alex a répondu), et garder l'ancienne valeur dans l'historique.
 */
async function writeFields(
  client: PoolClient,
  personId: string,
  values: Partial<Record<PersonField, string | LabeledValue[]>>,
  source: ChangeSource,
  actor: Actor,
): Promise<number> {
  const before = await currentValues(client, personId);
  const patch: Record<string, unknown> = {};
  const recorded: { field: PersonField; old: string | null; new: string | null }[] = [];
  for (const field of PERSON_FIELDS) {
    const next = values[field];
    if (next === undefined) continue;
    const old = serialize(before[field]);
    const now = serialize(next);
    if (old === now) continue;
    patch[PATCH_KEY[field]] = next;
    recorded.push({ field, old, new: now });
  }
  if (!recorded.length) return 0;
  await updatePerson(client, personId, patch, actor, new Date(), { history: false });
  for (const r of recorded)
    await client.query(
      `INSERT INTO crm_field_changes (person_id, field, old_value, new_value, source, source_item_id, source_date, origin)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [personId, r.field, r.old, r.new, source.source, source.sourceItemId, source.sourceDate, source.origin],
    );
  return recorded.length;
}

async function replaceEntry(
  client: PoolClient,
  personId: string,
  t: { field: "phones" | "emails"; index: number; value: string },
  value: string,
  origin: "confirmed" | "corrected",
  actor: Actor,
): Promise<number> {
  const before = await currentValues(client, personId);
  const list = [...before[t.field]];
  // Le numéro ou l'adresse a pu changer depuis l'affichage : on ne remplace que la valeur montrée à Alex.
  if (list[t.index]?.value !== t.value) throw new AppError("CONFLICT", "La fiche a changé depuis : recharge la page.");
  list[t.index] = { ...list[t.index]!, value: t.field === "emails" ? value.trim().toLowerCase() : value.trim() };
  return writeFields(client, personId, { [t.field]: list }, { source: "queue", sourceItemId: null, sourceDate: null, origin }, actor);
}

/** Les champs que l'historique connaît : ceux de la fiche, et les faits notés à la main (étape 10C). */
export const HISTORY_LABEL = {
  ...FIELD_LABEL,
  addresses: "Adresse postale",
  association: "Fonction associative",
  diploma: "Diplôme",
  move: "Déménagement",
} as const;
export type HistoryField = keyof typeof HISTORY_LABEL;

export type FieldChange = {
  id: string;
  field: HistoryField;
  label: string;
  oldValue: string | null;
  newValue: string | null;
  source: "mail" | "affiliation" | "queue" | "manual" | "icloud";
  sourceItemId: string | null;
  sourceDate: string | null;
  origin: "auto" | "confirmed" | "corrected" | "noted";
  /** La date du fait, quand elle est connue ; `at` est celle où SYLAS l'a appris. */
  factOn: string | null;
  at: string;
  undoneAt: string | null;
};

/** Lisible à l'écran : une liste d'adresses ou de numéros montrée comme ses valeurs. */
export function displayValue(value: string | null): string | null {
  if (value === null || !value.startsWith("[")) return value;
  try {
    return (JSON.parse(value) as LabeledValue[]).map((v) => v.value).join(", ") || null;
  } catch {
    return value;
  }
}

export async function listFieldChanges(db: Queryable, personId: string, limit = 30): Promise<FieldChange[]> {
  const rows = await db.query<{
    id: string;
    field: HistoryField;
    old_value: string | null;
    new_value: string | null;
    fact_on: string | null;
    source: FieldChange["source"];
    source_item_id: string | null;
    source_date: string | null;
    origin: FieldChange["origin"];
    created_at: Date;
    undone_at: Date | null;
  }>(
    `SELECT id, field, old_value, new_value, source, source_item_id, source_date::text AS source_date, fact_on::text AS fact_on, origin,
            created_at, undone_at FROM crm_field_changes WHERE person_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [personId, limit],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    field: r.field,
    label: HISTORY_LABEL[r.field],
    oldValue: displayValue(r.old_value),
    newValue: displayValue(r.new_value),
    source: r.source,
    sourceItemId: r.source_item_id,
    sourceDate: r.source_date,
    origin: r.origin,
    factOn: r.fact_on,
    at: iso(r.created_at),
    undoneAt: r.undone_at ? iso(r.undone_at) : null,
  }));
}

export const undoChangeSchema = z.strictObject({ id: z.uuid() });

/**
 * Remettre l'ancienne valeur. Refusé si la fiche a changé depuis (une correction plus récente d'Alex l'emporte) :
 * l'annulation ne réécrit jamais par-dessus autre chose que ce qu'elle a écrit.
 */
export async function undoFieldChange(db: Queryable, input: z.input<typeof undoChangeSchema>, actor: Actor) {
  const { id } = undoChangeSchema.parse(input);
  return withTransaction(db, async (client) => {
    const change = (
      await client.query<{ person_id: string; field: PersonField; old_value: string | null; new_value: string | null }>(
        `SELECT person_id, field, old_value, new_value FROM crm_field_changes WHERE id = $1 AND undone_at IS NULL FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!change) throw new AppError("NOT_FOUND", "Cette modification est introuvable ou déjà annulée.");
    if (!(PERSON_FIELDS as readonly string[]).includes(change.field)) {
      // Un fait noté se retire simplement ; une adresse ne se remet pas : l'ancienne n'est jamais gardée.
      if (change.field === ("addresses" as string))
        throw new AppError("INVALID_INPUT", "L'ancienne adresse n'est pas gardée : corrige-la dans la fiche.");
      await client.query(`UPDATE crm_field_changes SET undone_at = now() WHERE id = $1`, [id]);
      await emitEvent(client, { type: "crm.field_change_undone", actor, payload: { field: change.field } });
      return { personId: change.person_id };
    }
    const before = await currentValues(client, change.person_id);
    if (serialize(before[change.field]) !== change.new_value)
      throw new AppError("CONFLICT", "La fiche a changé depuis cette modification : corrige-la directement.");
    const list = change.field === "emails" || change.field === "phones";
    const restored =
      change.old_value === null ? (list ? [] : null) : list ? (JSON.parse(change.old_value) as LabeledValue[]) : change.old_value;
    await updatePerson(client, change.person_id, { [PATCH_KEY[change.field]]: restored }, actor, new Date(), { history: false });
    await client.query(`UPDATE crm_field_changes SET undone_at = now() WHERE id = $1`, [id]);
    await emitEvent(client, { type: "crm.field_change_undone", actor, payload: { field: change.field } });
    return { personId: change.person_id };
  });
}

// ── Complément automatique ───────────────────────────────────────────────────────────────────

/**
 * Compléter une fiche LOCALE dont la fonction ou l'organisation est vide, depuis la signature d'un mail que la
 * personne a écrit (source explicite et attribuable). Jamais une fiche iCloud (rien ne part vers Apple sans
 * réponse d'Alex), jamais un champ déjà rempli (une signature différente ne suffit pas à écraser), et jamais un
 * champ qu'Alex a déjà corrigé ou dont il a annulé un complément.
 */
export async function autofillFromSignatures(db: Queryable, actor: Actor, now = new Date(), options: { dryRun?: boolean } = {}) {
  if (!(await isModuleEnabled(db, "mails"))) return { filled: 0 };
  const peopleRows = (await loadPeople(db)).filter((p) => p.sync_state === "local");
  const people = new Map(peopleRows.map((p) => [p.item_id, p]));
  const decisions = await loadDecisions(db);
  const candidates = visible(await signatureCandidates(db, people, now), decisions, localDate(now));
  const touched = new Set(
    (
      await db.query<{ person_id: string; field: string }>(
        `SELECT DISTINCT person_id, field FROM crm_field_changes WHERE origin <> 'noted'`,
      )
    ).rows.map((r) => `${r.person_id}|${r.field}`),
  );
  let filled = 0;
  for (const item of candidates) {
    if (item.target.kind !== "signature") continue;
    const p = people.get(item.personId!)!;
    const values: Partial<Record<"job_title" | "organization", string>> = {};
    for (const field of ["job_title", "organization"] as const) {
      const proposed = item.target.values[field];
      if (proposed && !p[field]?.trim() && !touched.has(`${p.item_id}|${field}`)) values[field] = proposed;
    }
    if (!Object.keys(values).length) continue;
    if (options.dryRun) {
      filled += Object.keys(values).length;
      continue;
    }
    const mailId = item.target.mailId;
    const mailDate = item.target.mailDate;
    filled += await withTransaction(db, async (client) => {
      const count = await writeFields(
        client,
        p.item_id,
        values,
        { source: "mail", sourceItemId: mailId, sourceDate: mailDate, origin: "auto" },
        actor,
      );
      if (count)
        await emitEvent(client, { type: "crm.queue_decided", actor, payload: { kind: "signature", decision: "auto", changes: count } });
      return count;
    });
  }
  return { filled };
}
