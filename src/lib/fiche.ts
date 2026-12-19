import { addDays, localDate, localTime } from "./time";

/**
 * Les fenêtres d'Aujourd'hui (plan unique 18, maquette M6) : une seule fiche,
 * typée, que chaque sorte remplit. Badge, titre, date, détails en deux
 * colonnes, « Lié dans SYLAS » et deux actions au plus. Pur : la page, la
 * route de lecture et les tests partagent ces types.
 */

/** Les sortes que la route sait relire (les autres fiches se composent depuis la ligne du fil). */
export const FICHE_KINDS = [
  "evenement",
  "tache",
  "mail",
  "colis",
  "anniversaire",
  "voyage",
  "seance",
  "prises",
  "echeance",
  "projet",
  "valider",
] as const;
export type FicheKind = (typeof FICHE_KINDS)[number];

/**
 * Une référence d'adresse : `evenement:<id>`, `evenement:<id>@<début ISO>` (une date d'une série), `tache:<id>`…
 * La séance du jour se désigne par sa date (`seance:2026-12-19`), un créneau de prises par sa date et son
 * heure exactes (`prises:2026-12-19T20:00`, plan unique 20). Une échéance désigne la facture reçue par
 * mail (`echeance:<mail>`), un projet son dossier (`projet:<projet>`, plan unique 21). Le lot de catégories
 * que Claude propose se désigne par `valider:classement` (plan unique 22).
 */
export type FicheRef = { kind: FicheKind; id: string; occurrence: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const SLOT = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/;
const ID_OF: Partial<Record<FicheKind, RegExp>> = { seance: DAY, prises: SLOT, valider: /^classement$/ };

export function parseFicheRef(value: string | null | undefined): FicheRef | null {
  if (!value || value.length > 120) return null;
  const match = /^([a-z]+):([^@]+)(?:@(.+))?$/.exec(value);
  if (!match) return null;
  const [, kind, id, occurrence] = match;
  if (!(FICHE_KINDS as readonly string[]).includes(kind!) || !(ID_OF[kind as FicheKind] ?? UUID).test(id!)) return null;
  if (occurrence !== undefined && (kind !== "evenement" || !ISO.test(occurrence) || Number.isNaN(Date.parse(occurrence)))) return null;
  return { kind: kind as FicheKind, id: id!, occurrence: occurrence ?? null };
}

export function formatFicheRef(ref: FicheRef): string {
  return `${ref.kind}:${ref.id}${ref.occurrence ? `@${ref.occurrence}` : ""}`;
}

/** Le paramètre d'adresse qui porte la fiche ouverte : un lien direct, et « précédent » qui la ferme. */
export const FICHE_PARAM = "fiche";

/** `sensitive` : un détail médical, masqué dès que la reconfirmation de 30 minutes expire (plan unique 20). */
export type FicheFact = { label: string; value: string; sensitive?: boolean };

/**
 * Une rangée de « Lié dans SYLAS » : une adresse de l'application, une autre fiche (ouverture enchaînée),
 * ou un geste qui crée l'élément lié (« Créer la tâche », plan unique 22), puis relit la fiche.
 */
export type FicheLink = { kind: string; label: string; sensitive?: boolean } & (
  | { href: string; fiche?: never; call?: never }
  | { fiche: string; href?: never; call?: never }
  | { call: { path: string; method: "POST"; body: unknown }; href?: never; fiche?: never }
);

/**
 * Une action : un lien (dans SYLAS, ou externe — une visio, un suivi de colis), ou un appel à une
 * route existante, qui écrit puis rafraîchit la page. Jamais d'envoi ni de paiement.
 */
export type FicheAction =
  | { kind: "link"; label: string; href: string; external?: boolean }
  | {
      kind: "call";
      label: string;
      path: string;
      method: "POST" | "PUT" | "PATCH";
      body: unknown;
      notice: string;
      /** Garder la fiche ouverte et dire ce qui est fait (le bouton disparaît : pas de second rappel). */
      keepOpen?: boolean;
      /**
       * Garder la fiche ouverte et la relire (plan unique 22) : ce qui reste après l'action s'affiche, le
       * bouton reste s'il a encore à faire. La réponse peut porter son propre `notice` (« 10 validées, 2 en échec »).
       */
      reload?: boolean;
    }
  /**
   * Une action qui touche plusieurs éléments (« Tout valider », plan unique 22) : un premier clic montre
   * le périmètre et les incertitudes, rien ne part avant « confirmLabel ».
   */
  | {
      kind: "confirm";
      label: string;
      scope: string[];
      confirmLabel: string;
      path: string;
      method: "POST";
      body: unknown;
      notice: string;
    }
  /** Un brouillon à relire et copier dans la fenêtre (plan unique 19) : rien ne part. */
  | { kind: "draft"; label: string; text: string; hint: string }
  /** Copier un texte exact (une communication structurée, plan unique 21) ; la fenêtre reste ouverte. */
  | { kind: "copy"; label: string; text: string; notice: string }
  /**
   * Choisir une date dans la fenêtre, puis l'appel à une route existante avec cette date dans `field`
   * (« Reporter », plan unique 21). `min` : pas avant ce jour.
   */
  | {
      kind: "date";
      label: string;
      prompt: string;
      path: string;
      method: "PATCH";
      body: Record<string, unknown>;
      field: string;
      min: string;
      value: string;
      notice: string;
    };

/** Une action qui ne peut pas se faire d'ici, avec sa raison écrite (« Omettre toute action impossible avec motif visible »). */
export type FicheUnavailable = { label: string; reason: string };

export type Fiche = {
  tag: string;
  title: string;
  when: string;
  facts: FicheFact[];
  links: FicheLink[];
  primary: FicheAction | null;
  secondary: FicheAction | null;
  unavailable?: FicheUnavailable[];
  /**
   * Une fiche de santé (plan unique 20) : ouverte, son détail vaut jusqu'à la fin de la reconfirmation ;
   * verrouillée, elle ne montre que des heures et des nombres et propose de reconfirmer.
   */
  health?: { until: string } | { locked: true };
};

/**
 * La fiche relue par la route complète celle composée depuis la ligne du fil : ses détails et ses
 * liens priment, les liens propres au fil (Vacances, par exemple) s'ajoutent, et une action
 * propre au fil (cocher l'habitude du rendez-vous) prend la place de la seconde.
 */
export function mergeFiche(loaded: Fiche, local: Fiche | null, localSecondary = false): Fiche {
  if (!local) return loaded;
  const hrefOf = (a: FicheAction | null) => (a?.kind === "link" ? a.href : undefined);
  // Un lien du fil déjà porté par une rangée ou par une action de la fiche relue ne se répète pas.
  const key = (l: FicheLink) => l.href ?? l.fiche ?? l.label;
  const known = new Set([...loaded.links.map(key), hrefOf(loaded.primary), hrefOf(loaded.secondary)]);
  return {
    ...loaded,
    links: [...loaded.links, ...local.links.filter((l) => !known.has(key(l)))],
    primary: loaded.primary ?? local.primary,
    secondary: localSecondary && local.secondary ? local.secondary : (loaded.secondary ?? local.secondary),
  };
}

/**
 * « Préparer avec SYLAS » (plan unique 19) : la phrase que l'Assistant reçoit, prête à relire, jamais
 * envoyée seule. Elle désigne le rendez-vous par son heure, sans recopier son titre ni son ordre du
 * jour : ce texte vient souvent d'une invitation (contenu externe) et ne doit pas devenir une
 * consigne d'Alex. L'Assistant lit le rendez-vous lui-même, et une conversation qui lit un contenu
 * externe perd ses actions.
 */
export function meetingPreparationDraft(start: Date, today: string): string {
  const day = localDate(start);
  const when = day === today ? "d'aujourd'hui" : day === addDays(today, 1) ? "de demain" : `du ${day.split("-").reverse().join("/")}`;
  return `Aide-moi à préparer mon rendez-vous ${when} à ${localTime(start)} : ce qu'il faut savoir, les mails et documents liés, et les points à aborder.`;
}
