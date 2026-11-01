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
  subject: string;
  inReplyTo: string | null;
  references: string | null;
  messageId: string;
  date: Date;
  body: string;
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

/** Message complet (CRLF), corps en texte UTF-8 encodé en base64 (lignes de 76 caractères). */
export function buildReplyMime(mail: ReplyMime): string {
  const headers = [
    `From: ${formatAddressHeader(mail.from)}`,
    `To: ${mail.to.map(formatAddressHeader).join(", ")}`,
    ...(mail.cc.length ? [`Cc: ${mail.cc.map(formatAddressHeader).join(", ")}`] : []),
    `Subject: ${encodeHeaderValue(mail.subject)}`,
    `Date: ${mail.date.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: ${mail.messageId}`,
    ...(mail.inReplyTo ? [`In-Reply-To: ${mail.inReplyTo}`] : []),
    ...(mail.references ? [`References: ${mail.references}`] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ];
  const body = Buffer.from(mail.body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64");
  const wrapped = body.match(/.{1,76}/g)?.join("\r\n") ?? "";
  return `${headers.join("\r\n")}\r\n\r\n${wrapped}\r\n`;
}

/** Encodage base64url demandé par l'API Gmail pour un message brut. */
export function toBase64Url(raw: string): string {
  return Buffer.from(raw, "utf8").toString("base64url");
}
