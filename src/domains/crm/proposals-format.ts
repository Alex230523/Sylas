/**
 * Fiches proposées : ce qui se calcule sans base (aussi utilisé par l'écran, donc sans dépendance au serveur).
 */

export type ProposalKind = "mail" | "thread";

/** Clé d'une proposition : « mail:adresse » ou « thread:identifiant ». */
export function proposalKey(kind: ProposalKind, ref: string): string {
  return `${kind}:${ref.toLowerCase()}`;
}

export function parseProposalKey(key: string): { kind: ProposalKind; ref: string } | null {
  const at = key.indexOf(":");
  const kind = key.slice(0, at);
  const ref = key.slice(at + 1);
  if ((kind !== "mail" && kind !== "thread") || ref.length < 3) return null;
  return { kind, ref };
}

/** Un nom qui n'est qu'un numéro de téléphone : WhatsApp le donne pour quelqu'un qui n'est pas dans le carnet. */
export function looksLikePhone(name: string): boolean {
  return /^\+?[\d\s().\-/]{6,}$/.test(name.trim()) && name.replace(/\D/g, "").length >= 6;
}

/** Une adresse automatique (ne-pas-repondre, notifications…) : personne à qui écrire. */
export function isAutomaticAddress(email: string): boolean {
  const local = email.split("@")[0] ?? "";
  return /^(no[-_.]?reply|ne[-_.]?pas[-_.]?repondre|do[-_.]?not[-_.]?reply|notifications?|mailer-daemon|postmaster|bounces?|newsletter|info|contact|hello|support|billing|facturation|news)([-_.+].*)?$/i.test(
    local,
  );
}

/**
 * Prénom et nom à partir du nom affiché. « Fictive, Camille » → Camille / Fictive ; « Camille Fictive » →
 * Camille / Fictive ; un seul mot → prénom seul. Guillemets et adresse entre chevrons retirés.
 */
export function splitDisplayName(raw: string | null | undefined): { givenName: string; familyName: string } {
  const clean = (raw ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/["'«»]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean || clean.includes("@") || looksLikePhone(clean)) return { givenName: "", familyName: "" };
  const comma = clean.split(",").map((part) => part.trim());
  if (comma.length === 2 && comma[0] && comma[1]) return { givenName: comma[1], familyName: comma[0] };
  const words = clean.split(" ");
  return { givenName: words[0]!, familyName: words.slice(1).join(" ") };
}

/** Nom sans accents, casse ni ponctuation, mots triés : « Fictive Camille » et « camille fictive » se valent. */
export function looseNameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .sort()
    .join(" ");
}

/** « 12 reçus, 5 envoyés » : les mots suivent le nombre. */
export function exchangeSummary(kind: ProposalKind, received: number, sent: number): string {
  const unit = kind === "mail" ? "mail" : "message";
  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  return `${plural(received, unit)} ${received > 1 ? "reçus" : "reçu"}, ${plural(sent, unit)} ${sent > 1 ? "envoyés" : "envoyé"}`;
}
