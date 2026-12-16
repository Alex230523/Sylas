import Link from "next/link";
import { ContextChip, Empty } from "@/components/hud";
import { formatDue } from "@/components/format";
import { FocusTimer } from "@/components/today/focus-timer";
import { localDate } from "@/lib/time";
import { getTask } from "@/domains/tasks/tasks";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Concentration" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Mode concentration (lot 14B) : une seule tâche à l'écran, un minuteur, et
 * « Terminé » qui la coche. Le menu reste là, mais rien d'autre ne réclame
 * l'attention. Sans tâche, le minuteur seul.
 */
export default async function FocusPage({ searchParams }: { searchParams: Promise<{ tache?: string }> }) {
  await requireOwnerPage();
  const { tache } = await searchParams;
  const today = localDate();
  const task = tache && UUID.test(tache) ? await getTask(getPool(), tache, today) : undefined;
  const due = task?.dueOn ? formatDue(task.dueOn, task.dueTime, today) : null;
  return (
    <div className="focus-page">
      <section className="panel focus-card" aria-labelledby="focus-title">
        <p className="tiny soft">Mode concentration</p>
        <h1 id="focus-title">{task ? task.title : "Un moment sans distraction"}</h1>
        {task && (
          <p className="cluster tiny">
            {task.contextLabel && <ContextChip label={task.contextLabel} color={task.contextColor} />}
            {due && <span>Échéance : {due.label}</span>}
            {task.estimateMinutes && <span>{task.estimateMinutes} min prévues</span>}
          </p>
        )}
        {task?.notes && <p className="prose">{task.notes}</p>}
        {tache && !task && <Empty>Cette tâche n&apos;existe plus. Le minuteur marche quand même.</Empty>}
        <FocusTimer
          taskId={task && task.status !== "done" ? task.id : null}
          defaultMinutes={
            task?.estimateMinutes && task.estimateMinutes <= 50
              ? task.estimateMinutes <= 15
                ? 15
                : task.estimateMinutes <= 25
                  ? 25
                  : 50
              : 25
          }
        />
        {task && (
          <Link className="lnk" href={`/taches/${task.id}`}>
            Fiche de la tâche →
          </Link>
        )}
      </section>
    </div>
  );
}
