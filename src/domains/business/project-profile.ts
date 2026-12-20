import { daysBetween } from "../../lib/time";
import { PROJECT_FEATURES } from "./project-card";

/**
 * Plan unique 30 : la fenêtre commune d'un projet — l'état explicite de chaque ligne « à faire », et
 * les liens d'en-tête selon le profil du projet. Sans base de données : la page et les tests l'importent.
 */

/** Ce qu'un projet est, quand SYLAS le sait par ses blocs propres ; sinon rien (projet générique). */
export function projectProfileLabel(contextId: string): string | null {
  const f = PROJECT_FEATURES[contextId];
  if (f?.allowances || f?.funding) return "Club";
  if (f?.payouts) return "Société";
  return null;
}

export type TodoTone = "late" | "soon" | "plan" | "wait" | "progress" | "none";
export type TodoState = { label: string; tone: TodoTone };

/**
 * L'état d'une ligne, calculé et dit en mots (jamais une couleur seule) : en retard, aujourd'hui, dans
 * n jours (7 jours ou moins), planifié, sans échéance ; une tâche en attente dit qui on attend, une
 * tâche commencée « En cours », une demande pas encore lue « Nouvelle demande ».
 */
export function todoState(
  row: { status: string; dueOn: string | null; waitingFor?: string | null; kind?: "task" | "request"; priority?: string },
  today: string,
): TodoState {
  // Plan unique 33 : une demande d'aide urgente le dit avant tout le reste (maquette M3).
  if (row.kind === "request" && row.priority === "urgent" && row.status !== "closed") return { label: "Urgent", tone: "late" };
  if (row.status === "waiting") return { label: row.waitingFor ? `On attend ${row.waitingFor}` : "En attente", tone: "wait" };
  if (row.dueOn && row.dueOn < today) return { label: "En retard", tone: "late" };
  if (row.dueOn === today) return { label: "Aujourd'hui", tone: "soon" };
  if (row.status === "in_progress") return { label: "En cours", tone: "progress" };
  if (row.kind === "request" && row.status === "new") return { label: "Nouvelle demande", tone: "soon" };
  if (row.dueOn) {
    const days = daysBetween(today, row.dueOn);
    return days <= 7 ? { label: days === 1 ? "Demain" : `Dans ${days} jours`, tone: "soon" } : { label: "Planifié", tone: "plan" };
  }
  return { label: "Sans échéance", tone: "none" };
}

/** Ordre des lignes : en retard d'abord, puis par échéance ; sans échéance à la fin. */
export function todoOrder(a: { dueOn: string | null; title: string }, b: { dueOn: string | null; title: string }): number {
  return (a.dueOn ?? "9999-12-31").localeCompare(b.dueOn ?? "9999-12-31") || a.title.localeCompare(b.title);
}

export type ProfileLink = { label: string; href: string; external?: boolean };

/**
 * Les liens de contexte de l'en-tête, selon le profil du projet et les modules allumés : les mails du
 * projet, ses documents et ses notes pour tous ; pour une application branchée, ses demandes et tâches
 * dans le méga hub et l'application elle-même ; pour le club, ses finances.
 */
export function profileLinks(
  contextId: string,
  apps: readonly { appId: string; label: string; appUrl: string | null }[],
  modules: ReadonlySet<string>,
): ProfileLink[] {
  const id = encodeURIComponent(contextId);
  const out: ProfileLink[] = [];
  if (modules.has("mails")) out.push({ label: "Mails du projet", href: `/mails?vue=tout&casquette=${id}` });
  if (modules.has("documents")) out.push({ label: "Documents", href: `/documents?contexte=${id}` });
  if (modules.has("notes")) out.push({ label: "Notes", href: `/notes?projet=${id}` });
  for (const app of apps) {
    if (modules.has("mega-hub")) out.push({ label: `Demandes ${app.label}`, href: `/hub?app=${encodeURIComponent(app.appId)}` });
    // Seule une adresse web est un lien : une valeur inattendue dans la configuration ne devient pas un lien.
    if (app.appUrl && /^https:\/\//.test(app.appUrl)) out.push({ label: `Ouvrir ${app.label}`, href: app.appUrl, external: true });
  }
  if (PROJECT_FEATURES[contextId]?.funding && modules.has("finances")) out.push({ label: "Finances", href: "/finances" });
  return out;
}
