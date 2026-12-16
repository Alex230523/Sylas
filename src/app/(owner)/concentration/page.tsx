import Link from "next/link";
import type { CSSProperties } from "react";
import { Empty } from "@/components/hud";
import { formatDue } from "@/components/format";
import { FocusSteps } from "@/components/today/focus-steps";
import { FocusTimer } from "@/components/today/focus-timer";
import { localDate, localTime } from "@/lib/time";
import { listLinks } from "@/lib/items/links";
import { listModules } from "@/lib/modules/settings";
import { unreadCount } from "@/lib/notifications/notifications";
import { listOccurrences } from "@/domains/calendar/events";
import { countMailViews } from "@/domains/mail/inbox";
import { getTask, listTasks } from "@/domains/tasks/tasks";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Concentration" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/**
 * Mode concentration (lot 14B, maquette du 16 décembre) : plein écran sombre,
 * sans menu. À gauche la tâche (casquette, titre, sous-tâches à cocher,
 * éléments liés) ; à droite le minuteur en anneau. En bas, ce qui vient
 * ensuite et ce qui attendra la fin. Sans tâche, le minuteur seul.
 */
export default async function FocusPage({ searchParams }: { searchParams: Promise<{ tache?: string }> }) {
  await requireOwnerPage();
  const { tache } = await searchParams;
  const pool = getPool();
  const today = localDate();
  const now = new Date();
  const task = tache && UUID.test(tache) ? await getTask(pool, tache, today) : undefined;
  const [steps, links, modules, upcoming, unread] = await Promise.all([
    task ? listTasks(pool, { parentTaskId: task.id, today }) : [],
    task ? listLinks(pool, task.id) : [],
    listModules(pool),
    listOccurrences(pool, now, new Date(now.getTime() + 12 * 3600_000)),
    unreadCount(pool),
  ]);
  const mailsOn = modules.find((m) => m.id === "mails")?.enabled ?? false;
  const mails = mailsOn ? (await countMailViews(pool))["a-traiter"] : 0;
  const next = upcoming.find((o) => !o.allDay && o.status !== "cancelled" && o.start > now);
  const due = task?.dueOn ? formatDue(task.dueOn, task.dueTime, today) : null;
  const waiting = [mails ? plural(mails, "mail") + " à traiter" : "", unread ? plural(unread, "notification") : ""].filter(Boolean);
  const minutes =
    task?.estimateMinutes && task.estimateMinutes <= 50 ? (task.estimateMinutes <= 15 ? 15 : task.estimateMinutes <= 25 ? 25 : 50) : 25;

  return (
    <div className="focus-page">
      <header className="focus-top">
        <span>Mode concentration · une seule chose à l&apos;écran</span>
        <Link className="btn focus-ghost" href="/">
          Quitter
        </Link>
      </header>
      <div className="focus-body">
        <section className="focus-task" aria-labelledby="focus-title">
          {task?.contextLabel && (
            <span className="focus-hat" style={task.contextColor ? ({ "--chip": task.contextColor } as CSSProperties) : undefined}>
              {task.contextLabel}
              {task.projectTitle ? ` · ${task.projectTitle}` : ""}
            </span>
          )}
          <h1 id="focus-title">{task ? task.title : "Un moment sans distraction"}</h1>
          {task && (due || task.estimateMinutes) && (
            <p className="focus-meta">
              {[due ? `Échéance : ${due.label}` : "", task.estimateMinutes ? `${task.estimateMinutes} min prévues` : ""]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          {steps.length > 0 && (
            <FocusSteps steps={steps.map((s) => ({ id: s.id, title: s.title, done: s.status === "done" || s.status === "cancelled" }))} />
          )}
          {task?.notes && <p className="focus-notes">{task.notes}</p>}
          {links.length > 0 && (
            <ul className="focus-links" aria-label="Lié à cette tâche">
              {links
                .filter((l) => !l.item.archived)
                .slice(0, 4)
                .map((l) => (
                  <li key={l.linkId}>
                    <Link href={`/elements/${l.item.id}`}>{l.item.title}</Link>
                  </li>
                ))}
            </ul>
          )}
          {tache && !task && <Empty>Cette tâche n&apos;existe plus. Le minuteur marche quand même.</Empty>}
          {task && (
            <Link className="focus-link" href={`/taches/${task.id}`}>
              Fiche de la tâche →
            </Link>
          )}
        </section>
        <FocusTimer taskId={task && task.status !== "done" ? task.id : null} defaultMinutes={minutes} />
      </div>
      <footer className="focus-bottom">
        <span>{next ? `Ensuite : ${next.title} à ${localTime(next.start)}` : "Rien d'autre à l'agenda dans les prochaines heures."}</span>
        <span>{waiting.length ? `Ça attendra la fin : ${waiting.join(", ")}` : "Rien ne t'attend ailleurs."}</span>
      </footer>
    </div>
  );
}
