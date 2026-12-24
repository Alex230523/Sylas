/**
 * Ce que l'en-tête List-Unsubscribe d'un mail permet (RFC 2369), relu avec méfiance : il est écrit par l'expéditeur.
 * SYLAS ne s'en sert jamais seul : Alex ouvre la page ou envoie le mail lui-même. Fichier pur.
 */
export type UnsubscribeOptions = {
  /** Page de désabonnement, en HTTPS seulement ; `foreign` : son domaine n'est pas celui de l'expéditeur. */
  link: { url: string; host: string; foreign: boolean } | null;
  mail: { to: string; subject: string; body: string } | null;
};

const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
/** Les deux derniers segments : assez pour comparer deux domaines, sans liste officielle. */
const site = (host: string) => host.toLowerCase().split(".").slice(-2).join(".");
const oneLine = (text: string, max: number) =>
  text
    .replace(/\p{Cc}+/gu, " ")
    .trim()
    .slice(0, max);

export function parseUnsubscribe(header: string | null, from: string | null): UnsubscribeOptions {
  const out: UnsubscribeOptions = { link: null, mail: null };
  for (const [, raw] of (header ?? "").slice(0, 10_000).matchAll(/<([^<>]{1,3000})>/g)) {
    let url: URL;
    try {
      url = new URL(raw!.replace(/\s+/g, ""));
    } catch {
      continue;
    }
    if (url.protocol === "https:" && !out.link && url.hostname.includes(".") && !url.username && !url.password) {
      const sender = from?.split("@").pop() ?? "";
      out.link = { url: url.href, host: url.hostname, foreign: site(url.hostname) !== site(sender) };
    } else if (url.protocol === "mailto:" && !out.mail) {
      let to: string;
      try {
        to = decodeURIComponent(url.pathname).trim().toLowerCase();
      } catch {
        continue;
      }
      // Un seul destinataire : ni copie, ni liste glissée dans l'adresse.
      if (!ADDRESS.test(to)) continue;
      out.mail = {
        to,
        subject: oneLine(url.searchParams.get("subject") ?? "", 200) || "unsubscribe",
        body: oneLine(url.searchParams.get("body") ?? "", 1000),
      };
    }
  }
  return out;
}
