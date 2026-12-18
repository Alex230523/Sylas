import type { Context } from "./contexts";

/**
 * Quelles casquettes sont des PROJETS (plan unique, étape 01, 18/12/2026).
 *
 * Une casquette range des données (événements, tâches, mails, notes) ; elle
 * ne devient pas un projet pour autant. Couple, Famille, Amis, Foyer et
 * Vacances sont des catégories du calendrier : jamais de carte projet, ni sur
 * Aujourd'hui ni dans Projets (/hub), ni de fenêtre /projets/[id]. Perso,
 * Santé, Sport et le Homestead ne l'étaient déjà pas.
 *
 * La règle tient aux IDENTIFIANTS, stables, jamais aux libellés : renommer
 * « Amis » en « Potes » ne la fait pas changer. Une sous-casquette d'une
 * casquette personnelle (une « Voisins » rangée sous Perso) est personnelle
 * elle aussi ; une sous-casquette d'un projet reste un projet.
 */
export const CALENDAR_CATEGORY_IDS = ["couple", "famille", "amis", "foyer", "vacances"] as const;

/** Casquettes qui ne sont pas des projets : les cinq catégories, et les exclusions d'avant (Perso, Santé, Sport, Homestead). */
export const NOT_PROJECT_IDS: ReadonlySet<string> = new Set(["perso", "sante", "sport", "homestead", ...CALENDAR_CATEGORY_IDS]);

export function isProjectContext(context: Pick<Context, "id" | "parent_id">): boolean {
  return !NOT_PROJECT_IDS.has(context.id) && !(context.parent_id !== null && NOT_PROJECT_IDS.has(context.parent_id));
}

/** Les casquettes qui sont des projets, dans leur ordre. */
export function projectContexts<C extends Pick<Context, "id" | "parent_id">>(contexts: readonly C[]): C[] {
  return contexts.filter(isProjectContext);
}

/**
 * Où mène un ancien lien /projets/<id> d'une casquette qui n'est pas un
 * projet : l'espace qui gère vraiment ses données.
 */
export function personalSpaceHref(context: Pick<Context, "id" | "parent_id">): string {
  const id = NOT_PROJECT_IDS.has(context.id) ? context.id : (context.parent_id ?? context.id);
  switch (id) {
    case "vacances":
      return "/voyages";
    case "foyer":
      return "/maison";
    case "sante":
      return "/sante";
    case "sport":
      return "/sport";
    case "homestead":
      return "/homestead";
    // Couple, Famille et Amis se gèrent dans les Contacts, par leur cercle (règle des catégories, plan unique 03).
    case "couple":
      return "/contacts?etiquette=partenaire";
    case "famille":
      return "/contacts?etiquette=famille";
    case "amis":
      return "/contacts?etiquette=ami";
    default:
      // Perso et ses autres sous-casquettes : l'agenda.
      return "/agenda";
  }
}
