import Link from "@/components/link";
import { Empty, Panel } from "../hud";
import { ProjectCardItem } from "./project-card";
import type { ProjectFilter, ProjectOrder, ProjectStatus } from "@/domains/business/project-arrange";
import type { HistoryRange } from "@/domains/business/format";
import type { ProjectAction, SinceVisit } from "@/domains/business/project-card";
import type { Bubbles } from "@/lib/today";
import { ScrollTabs } from "@/components/scroll-tabs";

export type ProjectCard = {
  id: string;
  label: string;
  color: string | null;
  bubbles: Bubbles;
  /** Plan unique 29 : sous le nom, les applications qui alimentent la carte (ou leur absence). */
  subtitle: string;
  /**
   * Trois chiffres au plus, avec leur historique : la courbe et l'écart de chaque période. L'écart est
   * null quand la série ne couvre pas la période (pas d'écart inventé) ; `since` dit depuis quand on sait.
   */
  metrics: {
    label: string;
    value: number;
    unit: string | null;
    trend: "up" | "down" | "flat" | null;
    since: string | null;
    ranges: Record<HistoryRange, { change: { delta: number; percent: number | null } | null; points: string }>;
  }[];
  /** Ce qui a changé depuis la dernière ouverture du projet ; null avant la première. */
  sinceVisit: SinceVisit | null;
  /** Deux actions au plus, selon le projet et les modules allumés. */
  actions: ProjectAction[];
  hubOpen: number;
  connected: boolean;
  /** Plan unique 28 : de quoi piloter le projet (vue complète de /hub). */
  status: ProjectStatus;
  favorite: boolean;
  nextAction: { title: string; dueOn: string | null; href: string } | null;
  nextEvent: { title: string; start: string; href: string } | null;
  waiting: { who: string; title: string; others: number; href: string } | null;
  counts: { mails: number; documents: number; contacts: number };
  /** Dernière modification d'un élément du projet (ISO) ; prochaine échéance (AAAA-MM-JJ). */
  lastActivity: string | null;
  nextDeadline: string | null;
  /** D'où viennent les chiffres : l'application, son état et sa dernière lecture réussie. */
  sources: { label: string; status: string; lastSuccessAt: string | null }[];
};

/**
 * Les projets (une carte par casquette professionnelle), avec les bulles
 * qu'Alex a définies : rouge pour aujourd'hui, jaune pour plus tard, bleu
 * pour un rendez-vous de la semaine, vert quand tout est en ordre. Les
 * chiffres viennent de l'application branchée au méga hub ; sans elle, la
 * carte le dit au lieu d'inventer. La carte elle-même : `project-card.tsx`.
 */
const FILTER_LABELS: Record<ProjectFilter, string> = {
  actifs: "Actifs",
  "en-attente": "En attente",
  archives: "Archivés",
  favoris: "Favoris",
  tous: "Tous",
};
const ORDER_LABELS: Record<ProjectOrder, string> = { echeance: "Prochaine échéance", activite: "Activité récente" };

/** Les commandes de la vue complète (/hub) : statut et tri, dans l'adresse (le détail d'un projet les garde). */
export type PilotageControls = {
  filter: ProjectFilter;
  order: ProjectOrder;
  /** Total de projets toutes vues confondues, pour dire combien sont cachés par le filtre. */
  total: number;
  href: (patch: { projets?: ProjectFilter; ordre?: ProjectOrder }) => string;
};

export function ProjectsPanel({
  projects,
  full = false,
  controls,
}: {
  projects: ProjectCard[];
  full?: boolean;
  controls?: PilotageControls;
}) {
  return (
    <Panel id="projets" title="Projets" span={12} aside={full ? <b>{projects.length}</b> : <Link href="/hub">Tout voir</Link>}>
      {controls && (
        <div className="stack" style={{ gap: 8, marginBottom: 12 }}>
          <ScrollTabs className="pilot-tabs" label="Projets à montrer">
            {(Object.keys(FILTER_LABELS) as ProjectFilter[]).map((f) => (
              <Link key={f} href={controls.href({ projets: f })} aria-current={f === controls.filter ? "page" : undefined}>
                {FILTER_LABELS[f]}
              </Link>
            ))}
          </ScrollTabs>
          <p className="tiny soft">
            Trier par :{" "}
            {(Object.keys(ORDER_LABELS) as ProjectOrder[]).map((o, i) => (
              <span key={o}>
                {i > 0 && " · "}
                {o === controls.order ? (
                  <b aria-current="true">{ORDER_LABELS[o]}</b>
                ) : (
                  <Link href={controls.href({ ordre: o })}>{ORDER_LABELS[o]}</Link>
                )}
              </span>
            ))}
            {" · "}Un projet est une casquette (Tigerstorm, Prêt…) ; les listes de tâches sont dans{" "}
            <Link href="/taches/projets">Tâches › Projets</Link>.
          </p>
        </div>
      )}
      {projects.length === 0 ? (
        <Empty>
          {controls && controls.total > 0
            ? `Aucun projet dans « ${FILTER_LABELS[controls.filter]} ».`
            : "Aucun projet. Couple, Famille, Amis, Foyer et Vacances restent des catégories de l'agenda."}
        </Empty>
      ) : (
        <ul className="projects">
          {projects.map((p) => (
            <ProjectCardItem key={p.id} p={p} full={full} />
          ))}
        </ul>
      )}
    </Panel>
  );
}
