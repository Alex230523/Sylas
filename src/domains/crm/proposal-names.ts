import { looksLikePhone } from "./proposals-format";

/**
 * Fiches proposées : lire un nom affiché d'un œil critique (1er janvier 2027). Ce qui est un prénom, un nom de
 * famille, une entreprise ; les MAJUSCULES remises en minuscules, sauf un sigle. Règles pures, sans base ni IA,
 * et prudentes : une proposition reste modifiable, et un doute se dit au lieu de se trancher en silence.
 */
export type ProposalName = {
  kind: "person" | "organization";
  givenName: string;
  familyName: string;
  /** L'entreprise elle-même, ou celle que le nom ou l'adresse laisse deviner pour une personne. */
  organization: string;
  /** Ce qu'Alex devrait relire, en une courte phrase ; `null` quand la lecture est sûre. */
  doubt: string | null;
};

/** Formes juridiques et sigles courants : ils restent en capitales. */
const LEGAL = new Set([
  "sa",
  "srl",
  "sprl",
  "asbl",
  "aisbl",
  "nv",
  "bv",
  "bvba",
  "vzw",
  "sas",
  "sarl",
  "scrl",
  "sc",
  "snc",
  "gmbh",
  "ag",
  "ltd",
  "llc",
  "inc",
  "plc",
  "bvx",
]);
const ORG_WORDS = new Set(
  "equipe team service services facturation billing support info contact newsletter shop store boutique club association federation commune ville banque bank assurance assurances groupe group agency agence studio university universite ecole hotel restaurant cabinet secretariat administration customer clients client compta comptabilite rh hr sales booking reservations reservation notification notifications noreply hello bonjour fondation foundation institut institute centre center mutualite syndic notaire notaires avocats garage pharmacie".split(
    " ",
  ),
);
const PARTICLES = new Set(["de", "der", "den", "du", "la", "le", "van", "von", "des", "d", "ter", "ten", "te"]);
/** Boîtes personnelles et fournisseurs d'accès : le domaine n'y dit rien de l'employeur. */
const PERSONAL_DOMAINS = new Set(
  "gmail googlemail hotmail outlook live msn yahoo ymail icloud me mac skynet telenet proximus voo scarlet belgacom gmx protonmail proton pm aol orange free laposte wanadoo sfr hey fastmail zoho mail edpnet tutanota tuta".split(
    " ",
  ),
);

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
const isUpper = (word: string) => /\p{Lu}/u.test(word) && word === word.toUpperCase();
/** En capitales ET assez long pour être un nom crié : « JF » ou « J.-P. » sont des initiales, pas un nom de famille. */
const isShouted = (word: string) => isUpper(word) && !word.includes(".") && word.replace(/[^\p{L}]/gu, "").length > 2;
const capital = (part: string) => (part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : part);
/** « JEAN-PIERRE » → « Jean-Pierre », « D'HONDT » → « D'Hondt ». */
const titleWord = (word: string) =>
  word
    .split("-")
    .map((piece) => piece.split("'").map(capital).join("'"))
    .join("-");

/**
 * Un mot en capitales redevient lisible, sauf un sigle. Dans un nom de personne, seules des initiales restent
 * en capitales (« JF », « J.-P. ») ; dans un nom d'organisation, un mot court ou une forme juridique aussi.
 */
function tidyWord(word: string, as: "person" | "organization"): string {
  if (!isUpper(word)) return word;
  const letters = word.replace(/[^\p{L}]/gu, "");
  if (LEGAL.has(fold(letters))) return word;
  if (as === "organization") return letters.length <= 4 ? word : titleWord(word);
  if (word.includes(".") || letters.length <= 2) return word;
  return titleWord(word);
}

function tidyFamily(words: string[]): string {
  const shouting = words.length > 0 && words.every(isUpper);
  return words
    .map((word, index) => {
      // « VAN DER BERG » → « Van der Berg » : la particule du milieu se lit en minuscules.
      if (shouting && index > 0 && index < words.length - 1 && PARTICLES.has(fold(word))) return word.toLowerCase();
      return tidyWord(word, "person");
    })
    .join(" ");
}

const tidyOrganization = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .map((word) => tidyWord(word, "organization"))
    .join(" ");

/** « camille@engie.example » → « Engie » ; rien pour une boîte personnelle. */
export function organizationFromEmail(email: string | null | undefined): string {
  const domain = (email ?? "").split("@")[1]?.toLowerCase() ?? "";
  const labels = domain.split(".").filter(Boolean);
  if (labels.length < 2) return "";
  // « mail.societe.co.uk » : le mot juste avant l'extension, en sautant « co », « com », « ac ».
  let label = labels[labels.length - 2]!;
  if (["co", "com", "ac", "org", "gov"].includes(label) && labels.length >= 3) label = labels[labels.length - 3]!;
  if (PERSONAL_DOMAINS.has(label) || label.length < 2) return "";
  return label.length <= 3 ? label.toUpperCase() : label.split("-").map(capital).join(" ");
}

function looksLikeOrganization(words: string[], email: string | null | undefined): boolean {
  const folded = words.map((word) => fold(word).replace(/[^a-z0-9&]/g, ""));
  if (folded.some((word) => LEGAL.has(word) || ORG_WORDS.has(word))) return true;
  if (words.some((word) => /[0-9&+|]/.test(word))) return true;
  // Un seul mot qui est aussi le domaine de l'adresse : « Proximus » <…@proximus.example>.
  const domain = (email ?? "").split("@")[1]?.split(".")[0]?.toLowerCase() ?? "";
  return words.length === 1 && domain.length > 2 && folded[0] === domain;
}

const EMPTY: ProposalName = { kind: "person", givenName: "", familyName: "", organization: "", doubt: null };

export function readProposalName(raw: string | null | undefined, email?: string | null): ProposalName {
  let clean = (raw ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/["«»]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const fromDomain = organizationFromEmail(email);
  if (!clean || clean.includes("@") || looksLikePhone(clean)) return { ...EMPTY, organization: fromDomain };

  // « Camille Fictive (Engie) », « Camille Fictive | Engie », « Camille from Notion », « Camille via LinkedIn ».
  let organization = "";
  const aside =
    /^(.+?)\s*\(([^)]{2,60})\)\s*$/.exec(clean) ??
    /^(.+?)\s+[|–—]\s+(.{2,60})$/.exec(clean) ??
    /^(.+?)\s+(?:from|de chez|chez|at|via)\s+(.{2,60})$/i.exec(clean);
  if (aside) {
    clean = aside[1]!.trim();
    organization = tidyOrganization(aside[2]!.trim());
  }

  const comma = clean.split(",").map((part) => part.trim());
  const words = clean.replace(/,/g, " ").split(" ").filter(Boolean);
  if (looksLikeOrganization(words, email))
    return {
      kind: "organization",
      givenName: "",
      familyName: "",
      organization: tidyOrganization(clean.replace(/,/g, " ")),
      doubt: "Entreprise ?",
    };

  const person = (given: string[], family: string[], doubt: string | null): ProposalName => ({
    kind: "person",
    givenName: given.map((word) => tidyWord(word, "person")).join(" "),
    familyName: tidyFamily(family),
    organization: organization || fromDomain,
    doubt,
  });
  if (comma.length === 2 && comma[0] && comma[1]) return person(comma[1].split(" "), comma[0].split(" "), null);
  if (words.length === 1) return person(words, [], null);

  // L'adresse « prenom.nom@ » ou « nom.prenom@ » dit l'ordre, quand ses deux mots sont ceux du nom affiché.
  const local = fold((email ?? "").split("@")[0] ?? "").split(/[._-]/);
  const first = fold(words[0]!);
  const last = fold(words[words.length - 1]!);
  if (words.length === 2 && local.length === 2 && local[0] === last && local[1] === first) return person([words[1]!], [words[0]!], null);
  // « GETTEMANS Laura » : le nom de famille en capitales vient d'abord.
  const leading = words.findIndex((word) => !isShouted(word));
  if (leading > 0 && words.slice(leading).every((word) => !isShouted(word)))
    return person(words.slice(leading), words.slice(0, leading), null);
  const trailing = words.length - [...words].reverse().findIndex((word) => !isShouted(word));
  if (trailing > 0 && trailing < words.length && words.slice(0, trailing).every((word) => !isShouted(word)))
    return person(words.slice(0, trailing), words.slice(trailing), null);
  const known = local.length === 2 && local[0] === first && local[1] === last;
  // Tout en capitales, ou trois mots et plus : l'ordre n'est pas écrit, on le signale.
  const doubt = known ? null : words.every(isShouted) || words.length > 3 ? "Prénom et nom à vérifier" : null;
  return person([words[0]!], words.slice(1), doubt);
}
