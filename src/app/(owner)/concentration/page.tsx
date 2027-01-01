import Link from "@/components/link";
import { Suspense, type CSSProperties } from "react";
import { Empty } from "@/components/hud";
import { formatDay, formatDue } from "@/components/format";
import { FocusSteps } from "@/components/today/focus-steps";
import { FocusTimer } from "@/components/today/focus-timer";
import { NextTrip } from "@/components/today/next-trip";
import { HOLD_DURING_PAUSE_MINUTES } from "@/lib/focus";
import { listLinks } from "@/lib/items/links";
import { listModules } from "@/lib/modules/settings";
import { listPushDevices } from "@/lib/notifications/push";
import { localDate } from "@/lib/time";
import { spokenTime } from "@/lib/today";
import { listOccurrences } from "@/domains/calendar/events";
import { countMailViews } from "@/domains/mail/inbox";
import { focusDigest, openFocusSession } from "@/domains/tasks/focus";
import { getProject } from "@/domains/tasks/projects";
import { getTask, listTasks } from "@/domains/tasks/tasks";
import { getHomeStation, trainsToAppointments } from "@/domains/travel/trains";
import { getPool, getPushSender, getTrainSource } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Concentration" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/**
 * Mode concentration (lot 14B ; plan unique 24, maquette M5) : plein écran sombre, sans menu. À
 * gauche la tâche (casquette et projet, dossier, titre, sous-tâches, éléments liés) ; à droite le
 * minuteur, lu depuis une séance enregistrée (échéance absolue : veille, onglet en arrière-plan et
 * rechargement ne le faussent pas). En haut l'heure de fin, et les notifications seulement si elles
 * sont vraiment retenues ; en bas à gauche ce qui vient ensuite (et quand partir, si un train est
 * connu), à droite ce qui est arrivé pendant la séance, distinct de ce qui attend en tout.
 */
export default async function FocusPage({ searchParams }: { searchParams: Promise<{ tache?: string }> }) {
  await requireOwnerPage();
  const { tache } = await searchParams;
  const pool = getPool();
  const today = localDate();
  const now = new Date();
  const open = await openFocusSession(pool);
  // Sans tâche dans l'adresse, la séance ouverte reprend là où elle en était.
  const wanted = tache && UUID.test(tache) ? tache : tache ? null : (open?.taskId ?? null);
  const task = wanted ? await getTask(pool, wanted, today) : undefined;
  const session = open && (tache ? open.taskId === wanted : true) ? open : null;
  const other = open && !session ? open : null;
  const [steps, links, modules, upcoming, devices, otherTask, project] = await Promise.all([
    task ? listTasks(pool, { parentTaskId: task.id, today }) : [],
    task ? listLinks(pool, task.id) : [],
    listModules(pool),
    listOccurrences(pool, now, new Date(now.getTime() + 12 * 3600_000)),
    listPushDevices(pool),
    other?.taskId ? getTask(pool, other.taskId, today) : undefined,
    task?.projectId ? getProject(pool, task.projectId) : undefined,
  ]);
  const on = (id: string) => modules.find((m) => m.id === id)?.enabled ?? false;
  const [digest, mailViews] = await Promise.all([
    focusDigest(pool, session?.startedAt ?? null, on("mails")),
    on("mails") ? countMailViews(pool) : null,
  ]);
  const next = upcoming.find((o) => !o.allDay && o.status !== "cancelled" && o.start > now);
  const homeStation = next && on("voyages") ? await getHomeStation(pool) : null;
  const trainSource = homeStation ? getTrainSource() : null;
  const appointments = trainSource ? trainsToAppointments(pool, trainSource) : null;

  const due = task?.dueOn ? formatDue(task.dueOn, task.dueTime, today) : null;
  const minutes =
    task?.estimateMinutes && task.estimateMinutes <= 50 ? (task.estimateMinutes <= 15 ? 15 : task.estimateMinutes <= 25 ? 25 : 50) : 25;

  // Les notifications ne sont dites « retenues » que si une séance les retient vraiment (src/lib/focus.ts)
  // et qu'un appareil pourrait sonner : sans téléphone abonné ni clés d'envoi, il n'y a rien à retenir.
  const pushes = devices.length > 0 && getPushSender() !== null;
  const pausedLong = session?.pausedAt ? now.getTime() - session.pausedAt.getTime() > HOLD_DURING_PAUSE_MINUTES * 60_000 : false;
  const holding = pushes && session !== null && !pausedLong;
  const top = [
    "Mode concentration",
    session?.endsAt ? `jusqu'à ${spokenTime(new Date(session.endsAt))}` : session ? "en pause" : "prêt à commencer",
    holding ? "notifications de SYLAS retenues sur ton téléphone, sauf les urgentes" : "",
  ].filter(Boolean);

  const totals = [
    mailViews?.["a-traiter"] ? `${plural(mailViews["a-traiter"], "mail")} à traiter` : "",
    digest.unreadNotifications
      ? `${plural(digest.unreadNotifications, "notification")} non lue${digest.unreadNotifications > 1 ? "s" : ""}`
      : "",
  ].filter(Boolean);
  const fresh = [
    digest.newMails ? plural(digest.newMails, "mail") : "",
    digest.newNotifications ? plural(digest.newNotifications, "notification") : "",
  ].filter(Boolean);
  const held = digest.heldNotifications
    ? ` (${digest.heldNotifications} retenue${digest.heldNotifications > 1 ? "s" : ""} sur ton téléphone)`
    : "";

  return (
    <div className="focus-page">
      <header className="focus-top">
        <span>{top.join(" · ")}</span>
        <Link className="btn focus-ghost" href="/">
          Quitter
          {session && <span className="sr"> (la séance continue)</span>}
        </Link>
      </header>
      {other && (
        <p className="focus-other" role="status">
          Une séance est déjà en cours{otherTask ? ` sur « ${otherTask.title} »` : ""}.{" "}
          <Link href={other.taskId ? `/concentration?tache=${other.taskId}` : "/concentration"}>La reprendre</Link>, ou commence celle-ci :
          l&apos;autre s&apos;arrêtera.
        </p>
      )}
      <div className="focus-body">
        <section className="focus-task" aria-labelledby="focus-title">
          {(task?.contextLabel || task?.projectTitle || project?.filingOn) && (
            <p className="focus-badges">
              {(task?.contextLabel || task?.projectTitle) && (
                <span className="focus-hat" style={task?.contextColor ? ({ "--chip": task.contextColor } as CSSProperties) : undefined}>
                  {[task?.contextLabel, task?.projectTitle].filter(Boolean).join(" · ")}
                </span>
              )}
              {project?.filingOn && (
                <Link className="focus-hat focus-file" href={`/taches/projets?fiche=projet%3A${project.id}`}>
                  Dépôt du dossier : {formatDay(project.filingOn)}
                </Link>
              )}
            </p>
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
            <Link className="btn small focus-ghost" href={`/taches/${task.id}`}>
              Fiche de la tâche
            </Link>
          )}
        </section>
        <FocusTimer
          // Une nouvelle séance, une pause, une reprise ou « + 10 min » : le minuteur repart de ce que dit le serveur.
          key={session ? `${session.id}:${session.endsAt ?? ""}:${session.remainingSeconds}:${session.plannedSeconds}` : "aucune"}
          taskId={task && task.status !== "done" && task.status !== "cancelled" ? task.id : null}
          defaultMinutes={minutes}
          session={
            session
              ? {
                  id: session.id,
                  endsAt: session.endsAt,
                  remainingSeconds: session.remainingSeconds,
                  plannedSeconds: session.plannedSeconds,
                }
              : null
          }
          serverNow={now.toISOString()}
        />
      </div>
      <footer className="focus-bottom">
        <span>
          {next ? (
            <>
              Ensuite : {next.title} à {spokenTime(next.start)}
              <Suspense fallback={null}>
                <FocusTrip eventId={next.eventId} start={next.start.toISOString()} appointments={appointments} />
              </Suspense>
            </>
          ) : (
            "Rien d'autre à l'agenda dans les prochaines heures."
          )}
        </span>
        <span>
          {session
            ? `${fresh.length ? `Pendant la séance : ${fresh.join(", ")}${held}` : "Rien de nouveau depuis le début de la séance"}${totals.length ? ` · en tout : ${totals.join(", ")}` : ""}`
            : totals.length
              ? `En attente : ${totals.join(", ")}`
              : "Rien ne t'attend ailleurs."}
        </span>
      </footer>
    </div>
  );
}

/** Le départ, seulement quand un train réel est connu (iRail) ; jamais une durée devinée. */
async function FocusTrip(props: Parameters<typeof NextTrip>[0] extends infer P ? Omit<P, "weather"> : never) {
  const line = await NextTrip({ ...props, weather: null });
  return line ? <> · {line}</> : null;
}
