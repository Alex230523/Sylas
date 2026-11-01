import Link from "next/link";
import { QuickAdd } from "@/components/tasks/quick-add";
import { TaskList } from "@/components/tasks/task-list";
import { toTaskItem } from "@/components/tasks/to-item";
import { listContexts } from "@/lib/contexts/contexts";
import { localDate } from "@/lib/time";
import { listCategories } from "@/domains/tasks/categories";
import { countTaskViews, listTasks, TASK_VIEWS, VIEW_LABELS, type TaskView } from "@/domains/tasks/tasks";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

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
  const [tasks, counts, contexts, categories] = await Promise.all([
    listTasks(pool, { view, today }),
    countTaskViews(pool, today),
    listContexts(pool),
    listCategories(pool),
  ]);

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
        <Link className="lnk" href="/taches/projets">
          Projets →
        </Link>
      </div>
      <section className="panel" aria-label="Saisie rapide">
        <QuickAdd today={today} contexts={contexts} categories={categories} destination={view === "a-trier" ? "inbox" : "todo"} />
      </section>
      <nav className="tabs" aria-label="Vues des tâches">
        {TASK_VIEWS.map((id) => (
          <Link key={id} href={id === "aujourdhui" ? "/taches" : `/taches?vue=${id}`} aria-current={id === view ? "page" : undefined}>
            {VIEW_LABELS[id]}
            {id !== "faites" && counts[id] > 0 && <span className="count">{counts[id]}</span>}
          </Link>
        ))}
      </nav>
      <section className="panel" aria-labelledby="vue-titre">
        <h2 id="vue-titre" className="lbl">
          <span>◢ {VIEW_LABELS[view]}</span>
          <span>{tasks.length}</span>
        </h2>
        <div className="stack" style={{ gap: 20 }}>
          {groups.map((group) => (
            <div key={group.label || "tout"} className="stack">
              {group.label && <h3 className="mono tiny muted">{group.label.toUpperCase()}</h3>}
              <TaskList tasks={group.tasks.map(toTaskItem)} today={today} empty={EMPTY[view]} triage={view === "a-trier"} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
