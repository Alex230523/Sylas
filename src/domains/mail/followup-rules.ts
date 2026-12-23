/**
 * Règles pures des suivis « en attente de réponse » (Communication V7, étape 10A, 12.1) : ce qui est une réponse et
 * ce qui n'en est pas, ce qui ressemble à une demande, et ce qui rapproche un message d'un mail resté sans réponse.
 * Sans IA : chaque conclusion se lit et s'explique.
 */

export const DEFAULT_FOLLOWUP_DAYS = 5;

export type IncomingKind = "reply" | "auto" | "failed";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’`]/g, "'").toLowerCase();

const BOUNCE_SENDER = /^(mailer-daemon|postmaster|mail-daemon|bounces?)([+.@-]|$)/;
const BOUNCE_SUBJECT =
  /(undeliver|delivery (status notification|failure|has failed)|returned mail|mail delivery failed|non remis|echec de (la )?(remise|distribution|livraison)|remise impossible|onbestelbaar)/;
const AUTO_SUBJECT =
  /^\s*((re|tr|sv|aw)\s*:\s*)*(reponse automatique|automatic reply|auto(matic)?[- ]?reply|autoreply|automatisch antwoord|out of (the )?office|absente?\b|absence\s*($|:|-|du\b|jusqu|temporaire)|afwezig|message d'absence|en conges?\b)/;

/** Une absence ou un accusé automatique, et un échec de livraison, ne sont pas des réponses. */
export function classifyIncoming(mail: { from: string | null; subject: string; isBulk: boolean }): IncomingKind {
  const subject = plain(mail.subject);
  if (BOUNCE_SENDER.test(plain(mail.from ?? "")) || BOUNCE_SUBJECT.test(subject)) return "failed";
  // `isBulk` porte aussi l'en-tête « Auto-Submitted » : un accusé de réception de helpdesk n'est pas une réponse.
  if (mail.isBulk || AUTO_SUBJECT.test(subject)) return "auto";
  return "reply";
}

const REQUEST =
  /\b(pou(vez|rriez|rrais|vais)[- ](vous|tu)|peux[- ]tu|merci de (me |nous )?(confirmer|repondre|dire|faire|envoyer|transmettre|preciser)|(j')?attends (ta|votre|vos|tes|une) (reponse|retour)|dans l'attente|tiens[- ]moi|tenez[- ]moi|dis[- ]moi|dites[- ]moi|(could|can|would) you|please (confirm|let|send)|let me know|looking forward to (your|hearing)|k[au]n je|kunt u|graag (een )?(antwoord|bevestiging))\b/;

/** Le texte pose une question ou demande quelque chose : l'écran propose de suivre la réponse, sans l'imposer. */
export function asksForReply(text: string): boolean {
  const own = plain(text)
    .split("\n")
    .filter((line) => !line.trimStart().startsWith(">"))
    .join("\n")
    // Le « ? » d'une adresse web n'est pas une question.
    .replace(/https?:\/\/\S+/g, "");
  return /\p{L}[^.!\n]{2,}\?/u.test(own) || REQUEST.test(own);
}

const COMMON = new Set(
  `bonjour bonsoir salut merci avance cordialement bonne journee soiree semaine bientot reponse repondre retour demande message mails
  concernant propos sujet votre notre leurs cette cela aussi alors apres avant encore toujours jamais comme comment quand lequel
  serait avoir etait etaient seront pouvez pouvoir pourriez voulez vouloir faire faites savoir suite nouveau nouvelle nouvelles
  aujourd demain lundi mardi mercredi jeudi vendredi samedi dimanche janvier fevrier avril juillet septembre octobre novembre decembre
  parce chose choses toute toutes plusieurs quelque quelques hello thanks thank please would could about regards
  envoyer envoye reviens revenir possible besoin beaucoup vraiment simplement`
    .split(/\s+/)
    .filter(Boolean),
);

/** Radical grossier (pluriels et accords simples) : « licences » et « licence » se rejoignent. */
const stem = (word: string) => word.replace(/(ements?|ations?)$/, "").replace(/(es|s|x|e)$/, "") || word;

function terms(text: string, exclude: Set<string>): Map<string, string> {
  const found = new Map<string, string>();
  for (const [word] of text.replace(/https?:\/\/\S+/g, " ").matchAll(/[\p{L}\p{N}]{4,}/gu)) {
    const key = plain(word);
    const root = stem(key);
    if (COMMON.has(key) || COMMON.has(root) || exclude.has(key) || root.length < 4 || /^(19|20)\d\d$/.test(key)) continue;
    if (!found.has(root)) found.set(root, word.toLowerCase());
  }
  return found;
}

export type MatchReason = { subject: string[]; body: string[] };

/**
 * Pourquoi un message répondrait à ce mail : un mot de l'objet, ou deux mots de la demande. La même personne ou la
 * proximité des dates ne suffisent pas (cahier 12.1) ; sans mot commun, rien n'est proposé.
 */
export function matchReason(
  mail: { subject: string; body: string },
  message: string,
  people: readonly (string | null)[] = [],
): MatchReason | null {
  const names = new Set(people.flatMap((n) => plain(n ?? "").split(/[^\p{L}\p{N}]+/u)));
  const said = terms(message, names);
  const subjectTerms = terms(mail.subject, names);
  const subject = [...subjectTerms].filter(([root]) => said.has(root)).map(([, word]) => word);
  const body = [...terms(mail.body, names)].filter(([root]) => said.has(root) && !subjectTerms.has(root)).map(([, word]) => word);
  if (!subject.length && body.length < 2) return null;
  return { subject: subject.slice(0, 3), body: body.slice(0, 3) };
}

/** Un extrait court autour du premier mot commun, jamais le message entier. */
export function excerptAround(message: string, words: readonly string[], size = 160): string {
  const text = message.replace(/\s+/g, " ").trim();
  if (text.length <= size) return text;
  const low = plain(text);
  const at = Math.max(0, Math.min(...words.map((w) => low.indexOf(stem(plain(w)))).filter((i) => i >= 0), text.length));
  const start = at >= text.length ? 0 : Math.max(0, Math.min(at - 50, text.length - size));
  return `${start > 0 ? "… " : ""}${text.slice(start, start + size).trim()}${start + size < text.length ? " …" : ""}`;
}

/** Le message de relance préparé : poli, court, avec ce qui manque encore. Rien n'est envoyé. */
export function nudgeParagraphs(input: { subject: string; days: number; remaining: string | null }): string[] {
  const what = input.subject.replace(/^\s*((re|tr|fw|fwd)\s*:\s*)+/i, "").trim() || "mon dernier mail";
  const since = input.days > 1 ? `, envoyé il y a ${input.days} jours` : "";
  return [
    "Bonjour,",
    `Je reviens vers vous au sujet de « ${what} »${since}.`,
    ...(input.remaining ? [`Il me manque encore : ${input.remaining}`] : ["Avez-vous pu y jeter un œil ?"]),
    "Merci d'avance et bonne journée.",
  ];
}
