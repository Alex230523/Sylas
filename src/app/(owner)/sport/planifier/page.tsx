import Link from "@/components/link";
import { formatDateTime } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { PlanSessionForm } from "@/components/sport/plan-session-form";
import { localDate } from "@/lib/time";
import { listCalendars } from "@/domains/calendar/calendars";
import { formatPrescription, exerciseLabel } from "@/domains/sport/exercises";
import { SPORT_IDS, SPORTS } from "@/domains/sport/format";
import { listRoutines } from "@/domains/sport/plan";
import { upcomingPlanned } from "@/domains/sport/planning";
import { listRunTemplates } from "@/domains/sport/run-templates";
import { formatTotals, PLAN_SECTION_IDS, PLAN_SECTIONS, type PlanSection } from "@/domains/sport/running";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sport — planifier" };

const STATE_LABELS = { upcoming: "à venir", missed: "pas encore faite", cancelled: "annulée" } as const;

/**
 * Planifier une séance dans l'agenda (plan unique 42) : la section, le modèle
 * choisi dans la bibliothèque filtrée, le jour et l'heure, la répétition.
 * `?section=course&modele=<id>` arrive tout prêt depuis une séance type ou un
 * modèle de sortie (« Planifier dans l'agenda »).
 */
export default async function PlanSessionPage({ searchParams }: { searchParams: Promise<{ section?: string; modele?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const query = await searchParams;
  const [routines, templates, calendars, planned] = await Promise.all([
    listRoutines(pool),
    listRunTemplates(pool),
    listCalendars(pool),
    upcomingPlanned(pool),
  ]);
  const section: PlanSection = (PLAN_SECTION_IDS as readonly string[]).includes(query.section ?? "")
    ? (query.section as PlanSection)
    : "salle";
  const routine = section === "salle" ? routines.find((r) => r.id === query.modele) : undefined;
  const template = section === "course" ? templates.find((t) => t.id === query.modele) : undefined;
  const writable = calendars.filter((c) => c.writable && c.syncEnabled);
  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/sport">Sport</Link> / Planifier
        </p>
        <h1 className="page-title">Planifier une séance</h1>
        <p className="page-intro">
          Choisis la section, puis + pour piocher dans sa bibliothèque. La séance prévue et son rendez-vous restent liés : déplacer le
          rendez-vous déplace la séance, le supprimer l&apos;annule, et la séance de ta montre vient s&apos;y ranger.
        </p>
      </div>
      <div className="g">
        <Panel id="planifier" title="Nouvelle séance" span={7}>
          {writable.length === 0 ? (
            <Empty>
              Aucun calendrier modifiable : connecte Apple Calendar dans <Link href="/reglages/agenda">Réglages › Agenda</Link>.
            </Empty>
          ) : (
            <PlanSessionForm
              today={localDate()}
              library={{
                salle: routines.map((r) => ({
                  id: r.id,
                  label: r.name,
                  detail: r.exercises.length
                    ? r.exercises.map((e) => `${exerciseLabel(e)} ${formatPrescription(e)}`).join(" · ")
                    : (r.content ?? ""),
                })),
                course: templates.map((t) => ({ id: t.id, label: t.name, detail: formatTotals(t.blocks) })),
              }}
              sports={SPORT_IDS.map((id) => ({ id, label: SPORTS[id].label }))}
              calendars={writable.map((c) => ({ id: c.id, label: c.displayName, isDefault: c.isDefault }))}
              initial={{
                section,
                choice: routine
                  ? { kind: "routine", id: routine.id, label: routine.name }
                  : template
                    ? { kind: "run", id: template.id, label: template.name }
                    : null,
              }}
            />
          )}
        </Panel>
        <Panel id="prevues" title="Séances prévues" span={5} aside={<b>{planned.length}</b>}>
          {planned.length === 0 ? (
            <Empty>Rien de prévu ces deux prochaines semaines.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {planned.map((p) => (
                <li key={p.workoutId} className="row routine-head">
                  <Link href={`/sport/seances/${p.workoutId}`}>
                    {p.name}
                    <span className="tiny muted" style={{ marginLeft: 6 }}>
                      ({PLAN_SECTIONS[p.section]})
                    </span>
                  </Link>
                  <span className="tiny muted">
                    {formatDateTime(p.start)} · {STATE_LABELS[p.state]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
