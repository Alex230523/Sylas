import type { AccountUsage } from "./account-choice";
import type { MailAddress } from "./message";

/**
 * Les contrôles facultatifs avant l'envoi d'un mail rédigé dans SYLAS (Communication V7, M11) : pièce promise et
 * absente, compte inhabituel pour le projet, formule de politesse qui ne va pas, prénom qui ne correspond pas, jour
 * et date incompatibles, montant différent du mail d'origine, réponse à beaucoup de monde, contenu privé. Chacun dit
 * sa cause ; Alex corrige ou poursuit. Tout se calcule ici, en local : aucun texte ne part vers un service pour ça.
 * Les blocages (destinataire invalide, message vide, lien dangereux) restent ceux de `checkDoc` et du serveur.
 * Fichier pur. Un contrôle ne recopie jamais une donnée sensible dans son message.
 */
export type SendCheck = { code: string; message: string };

export type SendCheckInput = {
  /** Le texte d'Alex seulement (sans la citation protégée). */
  text: string;
  kind: "new" | "reply" | "forward";
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  /** Le texte du mail d'origine (réponse, transfert). */
  originalText: string | null;
  /** Pièces jointes du mail (hors images du texte), et pièces du mail transféré qu'Alex a retirées. */
  attachments: number;
  originalAttachments: number;
  /** Aujourd'hui à Bruxelles, AAAA-MM-JJ : l'année d'une date écrite sans année. */
  today: string;
  connectorId: string;
  contextId: string | null;
  projectUsage: AccountUsage[];
  /** Les noms des comptes, pour dire lequel est l'habituel. */
  accountLabels: Record<string, string>;
};

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

// ── Pièce jointe promise ────────────────────────────────────────────────────────────────────────

const PROMISED =
  /\b(ci-?joints?|ci-?jointes?|en pi[eè]ces? jointes?|en annexes?|je (?:te|vous) (?:joins|envoie en pi[eè]ce)|attached|attachments?|in bijlage)\b|\bPJ\b/i;

// ── Politesse ───────────────────────────────────────────────────────────────────────────────────

const FORMAL_GREETING = /\b(madame|monsieur|ma[iî]tre|mesdames|messieurs)\b/i;
const INFORMAL_CLOSING = /\b(bises|bisous|biz|grosses bises|la bise|ciao|tchao)\b|\b[aà] ?\+(?!\d)/i;
const TU = /\b(tu|toi|ton|ta|tes|te)\b|\bt['’](?=\p{L})/giu;
const VOUS = /\b(vous|votre|vos)\b/gi;

// ── Prénom ──────────────────────────────────────────────────────────────────────────────────────

const GREETING_NAME = /^(?:bonjour|bonsoir|salut|hello|hi|coucou|hey|cher|ch[eè]re|dear)\s+([\p{Lu}][\p{L}'’-]+)/imu;
const NOT_A_NAME = new Set([
  "a",
  "à",
  "tous",
  "toutes",
  "tout",
  "madame",
  "monsieur",
  "maitre",
  "mesdames",
  "messieurs",
  "equipe",
  "everyone",
  "all",
  "les",
  "vous",
  "toi",
]);

// ── Jours et dates ──────────────────────────────────────────────────────────────────────────────

const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
const DAY_DATE =
  /\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+(\d{1,2})(?:er)?\s*(?:(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)|\/\s*(\d{1,2}))(?:\s*\/?\s*(\d{4}))?/giu;

/** Le jour de la semaine d'une date écrite « lundi 23 décembre » : l'année est la prochaine occurrence plausible. */
export function weekdayMismatches(text: string, today: string): { written: string; actual: string; date: string }[] {
  const [ty, tm, td] = today.split("-").map(Number) as [number, number, number];
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const out: { written: string; actual: string; date: string }[] = [];
  for (const m of text.matchAll(DAY_DATE)) {
    const day = Number(m[2]);
    const month = m[3] ? MONTHS.indexOf(fold(m[3])) + 1 : Number(m[4]);
    if (!month || month > 12 || day < 1 || day > 31) continue;
    let year = m[5] ? Number(m[5]) : ty;
    // Sans année : une date passée de plus de deux mois désigne l'année suivante (on écrit rarement sur le passé lointain).
    if (!m[5] && Date.UTC(year, month - 1, day) < todayUtc - 60 * 86_400_000) year += 1;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() !== month - 1) continue;
    const actual = DAYS[date.getUTCDay()]!;
    if (fold(m[1]!) !== actual)
      out.push({
        written: m[0].trim(),
        actual,
        date: `${day} ${MONTHS[month - 1]!.replace("fevrier", "février").replace("aout", "août").replace("decembre", "décembre")} ${year}`,
      });
  }
  return out;
}

// ── Montants ────────────────────────────────────────────────────────────────────────────────────

const AMOUNT =
  /(?:€\s?(\d{1,3}(?:[ .\u202f\u00a0]\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?))|(?:(\d{1,3}(?:[ .\u202f\u00a0]\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s?(?:€|eur\b|euros?\b))/gi;

/** Les montants en euros d'un texte, en centimes (« 1 250,50 € », « €12 », « 12.5 EUR »). */
export function amountsOf(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(AMOUNT)) {
    const raw = (m[1] ?? m[2] ?? "").replace(/[ \u202f\u00a0]/g, "");
    // « 1.250,50 » : le point sépare les milliers ; « 12.50 » : il sépare les centimes.
    const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : /\.\d{3}$/.test(raw) ? raw.replace(/\./g, "") : raw;
    const value = Math.round(Number(normalized) * 100);
    if (Number.isFinite(value) && value > 0) out.add(value);
  }
  return [...out];
}
const euros = (cents: number) => `${(cents / 100).toLocaleString("fr-BE", { minimumFractionDigits: cents % 100 ? 2 : 0 })} €`;

// ── Contenu privé ───────────────────────────────────────────────────────────────────────────────

const PRIVATE: { label: string; pattern: RegExp }[] = [
  { label: "un numéro de compte (IBAN)", pattern: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/ },
  { label: "un numéro de carte", pattern: /\b(?:\d{4}[ -]?){3}\d{4}\b/ },
  { label: "un numéro de registre national", pattern: /\b\d{2}[.\s]?\d{2}[.\s]?\d{2}[-\s]\d{3}[.\s]?\d{2}\b/ },
  { label: "un mot de passe ou un code secret", pattern: /\b(mot de passe|password|mdp|code (?:pin|secret))\s*[:=]/i },
  { label: "un code de vérification", pattern: /\bcode(?: de (?:v[ée]rification|confirmation|s[ée]curit[ée]))?\s*[:=]?\s*\d{6}\b/i },
];

/** Ce que le texte semble contenir de privé (IBAN, carte, registre national, mot de passe, code), sans le recopier. */
export const privateContentLabels = (text: string) => PRIVATE.filter((p) => p.pattern.test(text)).map((p) => p.label);

export const WIDE_REPLY = 6;

export function sendChecks(input: SendCheckInput): SendCheck[] {
  const out: SendCheck[] = [];
  const text = input.text;
  const recipients = [...input.to, ...input.cc];

  if (input.attachments === 0 && PROMISED.test(text))
    out.push({ code: "attachment_promised", message: "Le texte annonce une pièce jointe, mais aucune n'est jointe." });
  if (input.kind === "forward" && input.originalAttachments > 0)
    out.push({
      code: "forward_attachments",
      message:
        input.originalAttachments === 1
          ? "Une pièce jointe du mail transféré a été retirée : elle ne partira pas."
          : `${input.originalAttachments} pièces jointes du mail transféré ont été retirées : elles ne partiront pas.`,
    });

  if (input.contextId) {
    const sorted = [...input.projectUsage].sort((a, b) => b.count - a.count);
    const usual = sorted[0];
    const mine = input.projectUsage.find((u) => u.connectorId === input.connectorId)?.count ?? 0;
    if (usual && usual.connectorId !== input.connectorId && usual.count >= 3 && mine === 0)
      out.push({
        code: "unusual_account",
        message: `Ce projet passe d'habitude par « ${input.accountLabels[usual.connectorId] ?? usual.connectorId} » (${usual.count} mails) ; ce compte-ci n'y a jamais servi.`,
      });
  }

  const formal = FORMAL_GREETING.test(text);
  const tu = [...text.matchAll(TU)].length;
  const vous = [...text.matchAll(VOUS)].length;
  if (formal && (tu > 0 || INFORMAL_CLOSING.test(text)))
    out.push({
      code: "politeness",
      message: "Formule de politesse inadaptée : « Madame / Monsieur » avec un tutoiement ou une formule familière.",
    });
  else if (recipients.length === 1 && tu > 0 && vous > 0)
    out.push({ code: "politeness", message: "Le texte mélange tutoiement et vouvoiement pour un seul destinataire." });

  const greeted = GREETING_NAME.exec(text.split("\n").slice(0, 3).join("\n"))?.[1];
  const named = input.to.filter((a) => a.name?.trim());
  if (greeted && !NOT_A_NAME.has(fold(greeted)) && named.length) {
    const first = named.map((a) => fold(a.name!.trim().split(/\s+/)[0]!));
    if (!first.includes(fold(greeted)))
      out.push({
        code: "first_name",
        message: `Tu salues « ${greeted} », mais ${named.length === 1 ? "le destinataire s'appelle" : "les destinataires s'appellent"} ${named.map((a) => a.name!.trim()).join(", ")}.`,
      });
  }

  for (const w of weekdayMismatches(text, input.today))
    out.push({ code: "weekday", message: `« ${w.written} » : le ${w.date} est un ${w.actual}.` });

  if (input.originalText && input.kind !== "new") {
    const before = amountsOf(input.originalText);
    const mine = amountsOf(text).filter((a) => !before.includes(a));
    if (before.length && mine.length)
      out.push({
        code: "amount",
        message: `${mine.length === 1 ? "Le montant" : "Les montants"} ${mine.map(euros).join(", ")} ${mine.length === 1 ? "n'apparaît" : "n'apparaissent"} pas dans le mail d'origine (${before.map(euros).join(", ")}).`,
      });
  }

  if (input.kind === "reply" && recipients.length >= WIDE_REPLY)
    out.push({
      code: "wide_reply",
      message: `Réponse à ${recipients.length} personnes : vérifie que toutes doivent la recevoir (la copie cachée est possible).`,
    });

  const found = privateContentLabels(text);
  if (found.length)
    out.push({
      code: "private",
      message: `Le texte semble contenir ${found.join(", ")} : vérifie que ${recipients.length + input.bcc.length > 1 ? "chaque destinataire" : "le destinataire"} doit le voir.`,
    });
  return out;
}
