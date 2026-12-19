/**
 * Plan unique 28 : statuts, filtres et tri des projets — sans base de données, pour qu'un composant du
 * navigateur (la fenêtre d'un projet) puisse les importer.
 */
export const PROJECT_STATUSES = ["active", "waiting", "archived"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = { active: "Actif", waiting: "En attente", archived: "Archivé" };

export const PROJECT_ORDERS = ["echeance", "activite"] as const;
export type ProjectOrder = (typeof PROJECT_ORDERS)[number];
export const PROJECT_FILTERS = ["actifs", "en-attente", "archives", "favoris", "tous"] as const;
export type ProjectFilter = (typeof PROJECT_FILTERS)[number];

type Sortable = {
  label: string;
  status: ProjectStatus;
  favorite: boolean;
  /** Date (AAAA-MM-JJ) de la prochaine échéance : prochaine action datée ou prochain rendez-vous. */
  nextDeadline: string | null;
  /** Instant ISO de la dernière activité. */
  lastActivity: string | null;
};

/** Filtre puis trie : les favoris toujours d'abord ; puis l'échéance la plus proche, ou l'activité la plus récente. */
export function arrangeProjects<T extends Sortable>(cards: readonly T[], filter: ProjectFilter, order: ProjectOrder): T[] {
  const kept = cards.filter((c) => {
    switch (filter) {
      case "actifs":
        return c.status === "active";
      case "en-attente":
        return c.status === "waiting";
      case "archives":
        return c.status === "archived";
      case "favoris":
        return c.favorite && c.status !== "archived";
      default:
        return true;
    }
  });
  return [...kept].sort(
    (a, b) =>
      Number(b.favorite) - Number(a.favorite) ||
      (order === "echeance"
        ? (a.nextDeadline ?? "9999-12-31").localeCompare(b.nextDeadline ?? "9999-12-31")
        : (b.lastActivity ?? "").localeCompare(a.lastActivity ?? "")) ||
      a.label.localeCompare(b.label, "fr"),
  );
}
