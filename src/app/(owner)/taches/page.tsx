import type { CSSProperties } from "react";
import Link from "@/components/link";
import { BarChart } from "@/components/charts/bar-chart";
import { formatDay } from "@/components/format";
import { Disclosure } from "@/components/disclosure";
import { LinkButton } from "@/components/hud";
import { QuickAdd } from "@/components/tasks/quick-add";
import { TaskComposer } from "@/components/tasks/task-composer";
import { TaskKpisPanel } from "@/components/tasks/task-kpis";
import { TaskList } from "@/components/tasks/task-list";
import { toTaskItem } from "@/components/tasks/to-item";
import { listContexts } from "@/lib/contexts/contexts";
import { localDate } from "@/lib/time";
import { listCategories } from "@/domains/tasks/categories";
import { listPeople } from "@/domains/crm/people";
import { listProjects } from "@/domains/tasks/projects";
import { completedPerWeek, countTaskViews, listTasks, taskKpis, TASK_VIEWS, VIEW_LABELS, type TaskView } from "@/domains/tasks/tasks";
import { taskSide } from "@/lib/task-side";
import { describeRecurrence } from "@/domains/tasks/recurrence-rules";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { ScrollTabs } from "@/components/scroll-tabs";

export const metadata = { title: "Tâches" };

const EMPTY: Record<TaskView, string> = {
  aujourdhui: "Rien d'urgent aujourd'hui : ni échéance, ni tâche prévue pour ce jour.",
  "a-trier": "Boîte vide : tout ce qui a été capturé est rangé.",
  contextes: "Aucune tâche active.",
  "a-venir": "Aucune échéance dans les deux prochaines semaines.",
  "en-attente": "Personne n'est attendu.",
  "un-jour": "Aucune idée en réserve.",
  faites: "Aucune tâche terminée ces 30 derniers jours.",
};

/**
 * Les tâches d'Alex : saisie rapide, et les vues du cahier des charges
 * (Aujourd'hui, Par contexte, En attente, Un jour peut-être) plus « À trier »
 * (captures à ranger), « À venir » et « Faites ».
 */
export default async function TasksPage({ searchParams }: { searchParams: Promise<{ vue?: string }> }) {
  await requireOwnerPage();
  const { vue } = await searchParams;
  const view: TaskView = (TASK_VIEWS as readonly string[]).includes(vue ?? "") ? (vue as TaskView) : "aujourdhui";
  const today = localDate();
  const pool = getPool();
  const [tasks, counts, contexts, categories, perWeek, kpis, projects, people, active, waiting] = await Promise.all([
    listTasks(pool, { view, today }),
    countTaskViews(pool, today),
    listContexts(pool),
    listCategories(pool),
    view === "faites" ? completedPerWeek(pool, today, 8) : Promise.resolve([]),
    taskKpis(pool, today),
    listProjects(pool),
    listPeople(pool),
    // Colonne de droite (style Givre) : les mêmes tâches, lues par casquette, par attente et par répétition.
    listTasks(pool, { view: "contextes", today }),
    listTasks(pool, { view: "en-attente", today }),
  ]);
  const side = taskSide(active, waiting, today);
  const busiest = Math.max(1, ...side.byContext.map((c) => c.count));

  const groups =
    view === "contextes"
      ? [...new Set(tasks.map((t) => t.contextLabel ?? "Sans contexte"))].map((label) => ({
          label,
          tasks: tasks.filter((t) => (t.contextLabel ?? "Sans contexte") === label),
        }))
      : [{ label: "", tasks }];

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Tâches</h1>
          <p className="page-intro">
            Urgence calculée (échéance × importance). Une phrase suffit : « Payer l&apos;assurance le 15/11 #perso !haute ».
          </p>
        </div>
        <LinkButton href="/reglages/taches" icon="settings">
          Réglages
        </LinkButton>
      </div>
      <section className="panel" aria-label="Saisie rapide">
        <QuickAdd today={today} contexts={contexts} categories={categories} destination={view === "a-trier" ? "inbox" : "todo"} />
        <Disclosure
          defaultOpen={false}
          summary={<summary className="composer-toggle">Tâche détaillée : projet, personnes, sous-tâches…</summary>}
        >
          <TaskComposer
            projects={projects.map((p) => ({ id: p.id, label: p.parentTitle ? `${p.parentTitle} › ${p.title}` : p.title }))}
            contexts={contexts.map((c) => ({ id: c.id, label: c.label }))}
            people={people.map((p) => ({ id: p.id, label: p.displayName }))}
          />
        </Disclosure>
      </section>
      <div className="tasks-layout">
        <div className="stack tasks-main">
          <ScrollTabs label="Vues des tâches">
            {TASK_VIEWS.map((id) => (
              <Link key={id} href={id === "aujourdhui" ? "/taches" : `/taches?vue=${id}`} aria-current={id === view ? "page" : undefined}>
                {VIEW_LABELS[id]}
                {id !== "faites" && counts[id] > 0 && <span className="count">{counts[id]}</span>}
              </Link>
            ))}
          </ScrollTabs>
          {view === "faites" && (
            <section className="panel" aria-label="Rythme">
              <BarChart
                title="Tâches faites par semaine (8 semaines)"
                bars={perWeek.map((w) => ({
                  label: new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "numeric", timeZone: "UTC" }).format(
                    new Date(`${w.week}T12:00:00Z`),
                  ),
                  longLabel: `semaine du ${formatDay(w.week)}`,
                  value: w.count,
                }))}
                format={(v) => String(v)}
                unitLabel="Tâches faites"
              />
            </section>
          )}
          <section className="panel" aria-labelledby="vue-titre">
            <h2 id="vue-titre" className="lbl">
              <span>{VIEW_LABELS[view]}</span>
              <span>{tasks.length}</span>
            </h2>
            <div className="stack" style={{ gap: 20 }}>
              {groups.map((group) => (
                <div key={group.label || "tout"} className="stack">
                  {group.label && <h3 className="mono tiny muted">{group.label}</h3>}
                  <TaskList tasks={group.tasks.map(toTaskItem)} today={today} empty={EMPTY[view]} triage={view === "a-trier"} />
                </div>
              ))}
            </div>
          </section>
        </div>
        <aside className="tasks-side" aria-label="En un coup d'œil">
          {side.byContext.length > 0 && (
            <section className="panel" aria-labelledby="t-casquettes">
              <h2 id="t-casquettes" className="lbl">
                <span>Par casquette</span>
                <Link href="/taches?vue=contextes">Tout voir</Link>
              </h2>
              <ul className="context-bars">
                {side.byContext.map((c) => (
                  <li key={c.label} style={{ "--chip": c.color ?? undefined } as CSSProperties}>
                    <span className="context-bars-label">{c.label}</span>
                    <span className="context-bars-track" aria-hidden="true">
                      <span style={{ width: `${Math.round((c.count / busiest) * 100)}%` }} />
                    </span>
                    <span className="mono">
                      {c.count}
                      <span className="sr"> tâche{c.count > 1 ? "s" : ""}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {side.waiting.length > 0 && (
            <section className="panel" aria-labelledby="t-attente-de">
              <h2 id="t-attente-de" className="lbl">
                <span>En attente de</span>
                <Link href="/taches?vue=en-attente">{side.waitingTotal}</Link>
              </h2>
              <ul className="side-rows">
                {side.waiting.map((t) => (
                  <li key={t.id}>
                    <Link href={`/taches/${t.id}`}>{t.title}</Link>
                    {t.waitingFor && <span className="tiny soft">{t.waitingFor}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {side.recurring.length > 0 && (
            <section className="panel" aria-labelledby="t-revient">
              <h2 id="t-revient" className="lbl">
                <span>Revient dans les 7 jours</span>
              </h2>
              <ul className="side-rows">
                {side.recurring.map((t) => (
                  <li key={t.id}>
                    <Link href={`/taches/${t.id}`}>{t.title}</Link>
                    <span className="tiny soft">
                      {formatDay(t.dueOn)} · {describeRecurrence(t.recurrence)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
      <TaskKpisPanel kpis={kpis} />
    </div>
  );
}
