/**
 * Les fenêtres d'Aujourd'hui (plan unique 18, maquette M6) : une seule fiche,
 * typée, que chaque sorte remplit. Badge, titre, date, détails en deux
 * colonnes, « Lié dans SYLAS » et deux actions au plus. Pur : la page, la
 * route de lecture et les tests partagent ces types sans rien importer d'autre.
 */

/** Les sortes que la route sait relire (les autres fiches se composent depuis la ligne du fil). */
export const FICHE_KINDS = ["evenement", "tache", "mail", "colis"] as const;
export type FicheKind = (typeof FICHE_KINDS)[number];

/** Une référence d'adresse : `evenement:<id>`, `evenement:<id>@<début ISO>` (une date d'une série), `tache:<id>`… */
export type FicheRef = { kind: FicheKind; id: string; occurrence: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

export function parseFicheRef(value: string | null | undefined): FicheRef | null {
  if (!value || value.length > 120) return null;
  const match = /^([a-z]+):([^@]+)(?:@(.+))?$/.exec(value);
  if (!match) return null;
  const [, kind, id, occurrence] = match;
  if (!(FICHE_KINDS as readonly string[]).includes(kind!) || !UUID.test(id!)) return null;
  if (occurrence !== undefined && (kind !== "evenement" || !ISO.test(occurrence) || Number.isNaN(Date.parse(occurrence)))) return null;
  return { kind: kind as FicheKind, id: id!, occurrence: occurrence ?? null };
}

export function formatFicheRef(ref: FicheRef): string {
  return `${ref.kind}:${ref.id}${ref.occurrence ? `@${ref.occurrence}` : ""}`;
}

/** Le paramètre d'adresse qui porte la fiche ouverte : un lien direct, et « précédent » qui la ferme. */
export const FICHE_PARAM = "fiche";

export type FicheFact = { label: string; value: string };

/** Une rangée de « Lié dans SYLAS » : une adresse de l'application, ou une autre fiche (ouverture enchaînée). */
export type FicheLink = { kind: string; label: string } & ({ href: string; fiche?: never } | { fiche: string; href?: never });

/**
 * Une action : un lien (dans SYLAS, ou externe — une visio, un suivi de colis), ou un appel à une
 * route existante, qui écrit puis rafraîchit la page. Jamais d'envoi ni de paiement.
 */
export type FicheAction =
  | { kind: "link"; label: string; href: string; external?: boolean }
  | { kind: "call"; label: string; path: string; method: "POST" | "PUT" | "PATCH"; body: unknown; notice: string };

export type Fiche = {
  tag: string;
  title: string;
  when: string;
  facts: FicheFact[];
  links: FicheLink[];
  primary: FicheAction | null;
  secondary: FicheAction | null;
};

/**
 * La fiche relue par la route complète celle composée depuis la ligne du fil : ses détails et ses
 * liens priment, les liens propres au fil (Vacances, par exemple) s'ajoutent, et une action
 * propre au fil (cocher l'habitude du rendez-vous) prend la place de la seconde.
 */
export function mergeFiche(loaded: Fiche, local: Fiche | null, localSecondary = false): Fiche {
  if (!local) return loaded;
  const known = new Set(loaded.links.map((l) => l.href ?? l.fiche));
  return {
    ...loaded,
    links: [...loaded.links, ...local.links.filter((l) => !known.has(l.href ?? l.fiche))],
    primary: loaded.primary ?? local.primary,
    secondary: localSecondary && local.secondary ? local.secondary : (loaded.secondary ?? local.secondary),
  };
}
