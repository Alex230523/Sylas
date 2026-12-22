import { randomUUID } from "node:crypto";
import { domainOf, encodeHeaderValue, formatAddressHeader } from "./addresses";
import type { MailAddress } from "./message";

/**
 * Construction d'une réponse au format RFC 5322 (envoyée par l'API Gmail) et
 * outils de réponse communs à Gmail et Outlook : objet « Re: », citation du
 * message d'origine, identifiant Message-ID. Fichier pur (horloge et
 * identifiants injectables dans les tests).
 */
export type ReplyMime = {
  from: MailAddress;
  to: MailAddress[];
  cc: MailAddress[];
  /** Copie cachée : l'en-tête Bcc est lu par Gmail pour l'envoi, puis retiré du message remis. */
  bcc?: MailAddress[];
  subject: string;
  inReplyTo: string | null;
  references: string | null;
  messageId: string;
  date: Date;
  body: string;
  /** Rendu HTML de la même révision (V7 M11) : le message part alors en multipart/alternative, texte puis HTML. */
  html?: string | null;
};

/** « Re: » une seule fois, même si l'objet commence déjà par Re, RE, Réf, AW ou Antw. */
export function replySubject(subject: string): string {
  const clean = subject.trim();
  return /^(re|réf|ref|aw|antw|sv)\s*:/i.test(clean) ? clean : `Re: ${clean || "(sans objet)"}`;
}

/** Message-ID propre à SYLAS, au domaine de l'expéditeur. */
export function newMessageId(from: string, id: string = randomUUID()): string {
  return `<${id}.sylas@${domainOf(from)}>`;
}

/** Chaîne References d'une réponse : celles du message d'origine, puis son Message-ID. */
export function replyReferences(references: string | null, inReplyTo: string | null): string | null {
  const ids = `${references ?? ""} ${inReplyTo ?? ""}`.match(/<[^<>\s]+>/g) ?? [];
  const unique = [...new Set(ids)];
  // Limite raisonnable : les 20 derniers identifiants suffisent aux logiciels de mail.
  return unique.length ? unique.slice(-20).join(" ") : null;
}

const DATE_FR = new Intl.DateTimeFormat("fr-BE", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Brussels",
});

/** Citation du message d'origine sous la réponse (« Le … , Paul a écrit : » puis lignes « > »). */
export function quoteOriginal(original: { from: MailAddress | null; sentAt: Date | null; bodyText: string | null }): string {
  const who = original.from
    ? original.from.name
      ? `${original.from.name} <${original.from.address}>`
      : original.from.address
    : "quelqu'un";
  const when = original.sentAt ? `Le ${DATE_FR.format(original.sentAt)}, ` : "";
  const lines = (original.bodyText ?? "").split("\n").slice(0, 200);
  return `${when}${who} a écrit :\n${lines.map((l) => (l ? `> ${l}` : ">")).join("\n")}`;
}

/** « Fwd: » une seule fois, même si l'objet est déjà un transfert (Fwd, TR, WG). */
export function forwardSubject(subject: string): string {
  const clean = subject.trim();
  return /^(fwd?|tr|wg)\s*:/i.test(clean) ? clean : `Fwd: ${clean || "(sans objet)"}`;
}

const who = (a: MailAddress) => (a.name ? `${a.name} <${a.address}>` : a.address);

/**
 * Le message transféré, sous le texte d'Alex (V7 M11) : son en-tête (De, Date, Objet, À, Cc) puis son texte, tel
 * quel. Protégé : il ne passe pas par l'éditeur et ne s'écrit qu'ici, pour l'aperçu comme pour l'envoi.
 */
export function forwardQuote(original: {
  from: MailAddress | null;
  to: MailAddress[];
  cc: MailAddress[];
  sentAt: Date | null;
  subject: string;
  bodyText: string | null;
}): string {
  const lines = [
    "---------- Message transféré ----------",
    `De : ${original.from ? who(original.from) : "(inconnu)"}`,
    ...(original.sentAt ? [`Date : ${DATE_FR.format(original.sentAt)}`] : []),
    `Objet : ${original.subject || "(sans objet)"}`,
    ...(original.to.length ? [`À : ${original.to.map(who).join(", ")}`] : []),
    ...(original.cc.length ? [`Cc : ${original.cc.map(who).join(", ")}`] : []),
    "",
    ...(original.bodyText ?? "").split("\n").slice(0, 400),
  ];
  return lines.join("\n");
}

const base64Lines = (text: string) =>
  Buffer.from(text.replace(/\r?\n/g, "\r\n"), "utf8")
    .toString("base64")
    .match(/.{1,76}/g)
    ?.join("\r\n") ?? "";

/**
 * Message complet (CRLF). Sans HTML : un corps texte UTF-8 en base64 (comme avant). Avec HTML : multipart/alternative,
 * la partie texte d'abord (le client qui ne lit pas le HTML la montre), puis la partie HTML, de la même révision.
 */
export function buildReplyMime(mail: ReplyMime, boundary: string = `sylas-${randomUUID()}`): string {
  const headers = [
    `From: ${formatAddressHeader(mail.from)}`,
    ...(mail.to.length ? [`To: ${mail.to.map(formatAddressHeader).join(", ")}`] : []),
    ...(mail.cc.length ? [`Cc: ${mail.cc.map(formatAddressHeader).join(", ")}`] : []),
    ...(mail.bcc?.length ? [`Bcc: ${mail.bcc.map(formatAddressHeader).join(", ")}`] : []),
    `Subject: ${encodeHeaderValue(mail.subject)}`,
    `Date: ${mail.date.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: ${mail.messageId}`,
    ...(mail.inReplyTo ? [`In-Reply-To: ${mail.inReplyTo}`] : []),
    ...(mail.references ? [`References: ${mail.references}`] : []),
    "MIME-Version: 1.0",
  ];
  if (!mail.html) {
    headers.push("Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64");
    return `${headers.join("\r\n")}\r\n\r\n${base64Lines(mail.body)}\r\n`;
  }
  headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
  const part = (type: string, content: string) =>
    [`--${boundary}`, `Content-Type: ${type}; charset=UTF-8`, "Content-Transfer-Encoding: base64", "", base64Lines(content)].join("\r\n");
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${mail.html}</body></html>`;
  return `${headers.join("\r\n")}\r\n\r\n${part("text/plain", mail.body)}\r\n${part("text/html", html)}\r\n--${boundary}--\r\n`;
}

/** Encodage base64url demandé par l'API Gmail pour un message brut. */
export function toBase64Url(raw: string): string {
  return Buffer.from(raw, "utf8").toString("base64url");
}
