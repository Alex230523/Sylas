import { AddMenu } from "@/components/add-menu";
import Link from "@/components/link";
import type { CSSProperties } from "react";
import { ContextChip, Empty } from "@/components/hud";
import { ProjectCreateForm } from "@/components/tasks/project-forms";
import { FicheButton, FicheHost } from "@/components/today/fiche-dialog";
import { listContexts } from "@/lib/contexts/contexts";
import { listProjects, PROJECT_STATUS_LABELS } from "@/domains/tasks/projects";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Projets" };

/** Projets et sous-projets, avec leur avancement (tâches faites / total). */
export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ termines?: string }> }) {
  await requireOwnerPage();
  const { termines } = await searchParams;
  const pool = getPool();
  const [projects, contexts] = await Promise.all([listProjects(pool, { includeDone: termines === "1" }), listContexts(pool)]);
  const parents = projects.filter((p) => !p.parentProjectId);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <p className="mono tiny muted">
            <Link href="/taches">Tâches</Link> / projets
          </p>
          <h1 className="page-title">Projets</h1>
          <p className="page-intro">Un projet regroupe des tâches, rangées par rubriques. Un sous-projet suffit pour les gros chantiers.</p>
        </div>
        <AddMenu
          entries={[
            {
              id: "nouveau",
              label: "Nouveau projet",
              title: "Nouveau projet",
              wide: true,
              content: (
                <ProjectCreateForm
                  contexts={contexts.map((c) => ({ id: c.id, label: c.label }))}
                  parents={parents.map((p) => ({ id: p.id, label: p.title }))}
                />
              ),
            },
          ]}
        />
      </div>
      <section className="panel" aria-labelledby="liste-projets">
        <h2 id="liste-projets" className="lbl">
          <span>Projets</span>
          <Link href={termines === "1" ? "/taches/projets" : "/taches/projets?termines=1"}>
            {termines === "1" ? "Masquer les terminés" : "Voir les terminés"}
          </Link>
        </h2>
        {projects.length === 0 ? (
          <Empty>
            Aucun projet. Crée le premier avec « + Nouveau projet », ou importe ceux de Notion (docs/runbooks/importer-depuis-notion.md).
          </Empty>
        ) : (
          <ul className="list">
            {projects.map((p) => {
              const total = p.openTasks + p.doneTasks;
              const progress = total ? Math.round((p.doneTasks / total) * 100) : 0;
              return (
                <li key={p.id} className="stack" style={{ gap: 6, marginLeft: p.parentProjectId ? 24 : 0 }}>
                  <div className="row">
                    <Link href={`/taches/projets/${p.id}`}>
                      {p.parentProjectId ? "↳ " : ""}
                      {p.title}
                    </Link>
                    <span className="cluster">
                      {p.contextLabel && <ContextChip label={p.contextLabel} color={p.contextColor} />}
                      {p.status !== "active" && <span className="chip">{PROJECT_STATUS_LABELS[p.status]}</span>}
                      <span className="mono tiny muted">
                        {p.doneTasks}/{total}
                      </span>
                      {/* La fenêtre du dossier (plan unique 21) : dépôt, tâches restantes, montant ; Commencer, Reporter. */}
                      <FicheButton fiche={`projet:${p.id}`} className="btn small" label={`Fenêtre du projet : ${p.title}`}>
                        Fenêtre
                      </FicheButton>
                    </span>
                  </div>
                  <div className="bar" role="img" aria-label={`${progress} % des tâches faites`}>
                    <span style={{ "--value": `${progress}%` } as CSSProperties} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <FicheHost kinds={["projet", "tache"]} />
    </div>
  );
}
