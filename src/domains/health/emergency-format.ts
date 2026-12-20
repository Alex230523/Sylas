import { nameTokens, normalizePhone } from "../crm/dedupe";

/**
 * Contacts d'urgence (plan unique 36) : ce qui se calcule sans la base.
 * Une référence pointe vers une fiche du CRM ; ce qu'elle dit (qui, le lien,
 * le numéro choisi) reste dans la Santé, chiffré.
 */

export const EMERGENCY_RELATIONS = {
  partner: "partenaire",
  parent: "parent",
  child: "enfant",
  sibling: "frère ou sœur",
  family: "autre famille",
  friend: "ami·e",
  neighbour: "voisin·e",
  colleague: "collègue",
  other: "autre",
} as const;
export type EmergencyRelation = keyof typeof EMERGENCY_RELATIONS;
export const EMERGENCY_RELATION_KEYS = Object.keys(EMERGENCY_RELATIONS) as [EmergencyRelation, ...EmergencyRelation[]];

/** Au-delà, la liste ne sert plus à appeler quelqu'un vite. */
export const MAX_EMERGENCY_CONTACTS = 10;

export type PhoneEntry = { label: string | null; value: string };

/** Deux écritures du même numéro (« 0470 12 34 56 », « +32 470 123 456 ») sont le même numéro. */
export function samePhone(a: string, b: string): boolean {
  const na = normalizePhone(a);
  const nb = normalizePhone(b);
  return na !== null && na === nb;
}

export type PhoneResolution = {
  /** Le numéro à appeler, ou null s'il n'y en a aucun. */
  phone: string | null;
  label: string | null;
  /**
   * chosen : celui qu'Alex a choisi, toujours sur la fiche ; first : aucun choix, le premier de la fiche ;
   * replaced : le numéro choisi n'est plus sur la fiche, on propose le premier ; saved : la fiche n'a plus
   * de numéro, on garde celui noté au choix ; none : aucun numéro nulle part.
   */
  source: "chosen" | "first" | "replaced" | "saved" | "none";
};

/**
 * Quel numéro appeler, d'après le choix noté, les numéros actuels de la fiche
 * et le numéro gardé au moment du choix (ce qui reste quand la fiche n'en a plus).
 */
export function resolvePhone(chosen: string | null, phones: readonly PhoneEntry[], saved: string | null = null): PhoneResolution {
  const usable = phones.filter((p) => p.value.trim());
  if (chosen) {
    const still = usable.find((p) => p.value === chosen || samePhone(p.value, chosen));
    if (still) return { phone: still.value, label: still.label, source: "chosen" };
    if (usable[0]) return { phone: usable[0].value, label: usable[0].label, source: "replaced" };
    return { phone: chosen, label: null, source: "saved" };
  }
  if (usable[0]) return { phone: usable[0].value, label: usable[0].label, source: "first" };
  if (saved) return { phone: saved, label: null, source: "saved" };
  return { phone: null, label: null, source: "none" };
}

/** Ce qu'il faut savoir d'un contact avant de l'appeler, en une phrase ; null si rien à signaler. */
export function phoneNotice(source: PhoneResolution["source"], chosen: string | null): string | null {
  switch (source) {
    case "replaced":
      return `Le numéro choisi (${chosen}) n'est plus sur sa fiche : celui-ci est le premier de la fiche.`;
    case "saved":
      return "Plus de numéro sur sa fiche : celui-ci est le numéro noté quand tu l'as choisie.";
    case "none":
      return "Aucun numéro : ajoute-en un sur sa fiche dans Contacts.";
    default:
      return null;
  }
}

/** Lien `tel:` sans espaces ni parenthèses, pour que l'iPhone compose tel quel. */
export function telHref(phone: string): string {
  const normalized = normalizePhone(phone);
  return `tel:${normalized ?? phone.replace(/[^\d+]/g, "")}`;
}

export type SuggestionPerson = { id: string; name: string; phones: readonly PhoneEntry[] };
export type EmergencySuggestion = { personId: string; name: string; phone: string | null; reason: "phone" | "name" };

/**
 * Personnes du CRM que le texte libre semble nommer : un numéro écrit dans le
 * texte qui est sur une fiche, ou un prénom et un nom présents tous deux. Ce
 * n'est qu'une proposition : rien n'est associé sans un geste d'Alex.
 */
export function suggestFromFreeText(
  text: string | null,
  people: readonly SuggestionPerson[],
  alreadyLinked: ReadonlySet<string>,
  limit = 5,
): EmergencySuggestion[] {
  if (!text?.trim()) return [];
  const numbers = (text.match(/\+?[\d][\d\s./()-]{6,}\d/g) ?? []).map((raw) => normalizePhone(raw)).filter((n): n is string => n !== null);
  const words = new Set(nameTokens(text));
  const found = new Map<string, EmergencySuggestion>();
  for (const person of people) {
    if (alreadyLinked.has(person.id)) continue;
    const byPhone = person.phones.find((p) => {
      const n = normalizePhone(p.value);
      return n !== null && numbers.includes(n);
    });
    if (byPhone) {
      found.set(person.id, { personId: person.id, name: person.name, phone: byPhone.value, reason: "phone" });
      continue;
    }
    const tokens = nameTokens(person.name).filter((t) => t.length > 1);
    if (tokens.length >= 2 && tokens.every((t) => words.has(t))) {
      found.set(person.id, { personId: person.id, name: person.name, phone: person.phones[0]?.value ?? null, reason: "name" });
    }
  }
  return [...found.values()]
    .sort((a, b) => (a.reason === b.reason ? a.name.localeCompare(b.name, "fr") : a.reason === "phone" ? -1 : 1))
    .slice(0, limit);
}
