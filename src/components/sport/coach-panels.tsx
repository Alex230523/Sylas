import Link from "@/components/link";
import { Panel } from "@/components/hud";
import { CoachWeek } from "@/components/sport/coach-week";
import { listCalendars } from "@/domains/calendar/calendars";
import { dayLabel } from "@/domains/sport/coach";
import type { weekProposal } from "@/domains/sport/coach-store";
import { listRoutines } from "@/domains/sport/plan";
import { listRunTemplates } from "@/domains/sport/run-templates";
import { getPool } from "@/server/runtime";

/**
 * La semaine proposée par les règles (plan unique 44), rangée dans Sport › Plan depuis le 31/12/2026
 * (conseiller unique, étape 3) : avant, elle avait sa page à part, « Conseils ». Une proposition à modifier,
 * vérifier, puis inscrire dans l'agenda ; calculée sur place, sans IA.
 */
export async function CoachPanels({
  view,
  days,
  allowed,
  weekStart,
}: {
  view: Extract<Awaited<ReturnType<typeof weekProposal>>, { enabled: true }>;
  days: { date: string; label: string }[];
  allowed: { salle: boolean; course: boolean };
  weekStart: string;
}) {
  const pool = getPool();
  const [routines, templates, calendars] = await Promise.all([listRoutines(pool), listRunTemplates(pool), listCalendars(pool)]);
  const canWrite = calendars.some((c) => c.writable && c.syncEnabled);
  const { proposal, ai } = view;

  return (
    <>
      <Panel id="proposition" title="Proposition pour la semaine" span={8} aside={<b>{proposal.suggestions.length} à vérifier</b>}>
        <div className="stack">
          <form className="cluster" method="get" action="/sport/plan#proposition">
            <input type="hidden" name="semaine" value={weekStart} />
            <input type="hidden" name="filtre" value="1" />
            <span className="tiny muted">Séances autorisées :</span>
            <label className="toggle">
              <input type="checkbox" name="salle" value="1" defaultChecked={allowed.salle} /> Salle
            </label>
            <label className="toggle">
              <input type="checkbox" name="course" value="1" defaultChecked={allowed.course} /> Course
            </label>
            <button type="submit" className="btn small">
              Recalculer
            </button>
          </form>
          {!canWrite && (
            <p className="alert" data-tone="warning">
              Aucun calendrier modifiable : connecte Apple Calendar dans <Link href="/reglages/agenda">Réglages › Agenda</Link> pour
              inscrire la semaine.
            </p>
          )}
          {/* Toujours rendu, même vide : après « Inscrire », la page relue peut ne plus rien proposer, et
              la confirmation « N séances inscrites » disparaissait avec le composant. Il dit lui-même le vide. */}
          <CoachWeek
            key={`${weekStart}-${allowed.salle}-${allowed.course}`}
            weekStart={weekStart}
            days={days}
            canWrite={canWrite}
            lines={proposal.suggestions.map((s) => ({
              key: s.key,
              date: s.date,
              time: s.time,
              minutes: s.minutes,
              section: s.section,
              sessionId: (s.routineId ?? s.runTemplateId)!,
              reasons: s.reasons,
            }))}
            routines={routines.map((r) => ({ id: r.id, name: r.name }))}
            templates={templates.map((t) => ({ id: t.id, name: t.name }))}
          />
        </div>
      </Panel>

      <Panel id="pourquoi" title="Pourquoi" span={4}>
        <div className="stack">
          {proposal.race && (
            <p>
              <b>{proposal.race.title}</b> le {dayLabel(proposal.race.on)}
              {proposal.race.daysAway >= 0 ? ` (dans ${proposal.race.daysAway} jours)` : ""}.
            </p>
          )}
          {proposal.notes.length > 0 && (
            <ul className="list tiny" style={{ gap: 4 }}>
              {proposal.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          <div>
            <h3 className="tiny muted">Données manquantes</h3>
            {proposal.missing.length === 0 ? (
              <p className="tiny soft">Aucune.</p>
            ) : (
              <ul className="list tiny" style={{ gap: 4 }}>
                {proposal.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="tiny muted">Comment c&apos;est calculé</h3>
            <p className="tiny soft">
              Sur place, par des règles écrites, sans IA ni appel payant : cette proposition ne quitte pas SYLAS. L&apos;avis de l&apos;IA,
              si tu en as demandé un, est dans « Conseil de la semaine », plus haut.
              {ai.aiConfigured ? " L'IA réglée ailleurs dans SYLAS n'est pas utilisée ici." : ""}
              {ai.budget === "exhausted" ? " Budget de l'IA épuisé ce mois-ci : sans effet ici." : ""} La forme du jour n&apos;est pas lue :
              le matin même, la version allégée est proposée si tu l&apos;as activée.
            </p>
          </div>
        </div>
      </Panel>
    </>
  );
}
