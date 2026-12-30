import Link from "@/components/link";
import { SportOverviewTabs } from "@/components/sport/sub-tabs";
import { Empty, Panel } from "@/components/hud";
import { CoachWeek } from "@/components/sport/coach-week";
import { addDays, localDate, localTime, startOfWeek } from "@/lib/time";
import { listCalendars } from "@/domains/calendar/calendars";
import { dayLabel } from "@/domains/sport/coach";
import { weekProposal } from "@/domains/sport/coach-store";
import { listRoutines } from "@/domains/sport/plan";
import { listPlannedSessions } from "@/domains/sport/planning";
import { listRunTemplates } from "@/domains/sport/run-templates";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sport — conseils" };

/**
 * Conseils facultatifs (plan unique 44) : une semaine d'entraînement proposée
 * par des règles locales, à modifier, vérifier puis inscrire dans l'agenda.
 * `?semaine=AAAA-MM-JJ` choisit la semaine ; `?salle=0` ou `?course=0`
 * retire une sorte de séance de la proposition.
 */
export default async function CoachPage({
  searchParams,
}: {
  searchParams: Promise<{ semaine?: string; salle?: string; course?: string; filtre?: string }>;
}) {
  await requireOwnerPage();
  const pool = getPool();
  const query = await searchParams;
  const today = localDate();
  // Le formulaire « Séances autorisées » envoie `filtre=1` et seulement les cases cochées ; un lien, `salle=0` ou `course=0`.
  const allowed = query.filtre
    ? { salle: query.salle === "1", course: query.course === "1" }
    : { salle: query.salle !== "0", course: query.course !== "0" };
  const view = await weekProposal(pool, { weekStart: query.semaine, allowed });
  const weekStart = view.weekStart;
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((date) => ({ date, label: dayLabel(date) }));
  const thisWeek = startOfWeek(today);
  const filters = `${allowed.salle ? "" : "&salle=0"}${allowed.course ? "" : "&course=0"}`;

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/sport">Sport</Link> / Conseils
        </p>
        <h1 className="page-title">Semaine d&apos;entraînement proposée</h1>
        <p className="page-intro">
          Semaine du {dayLabel(weekStart)}. Une proposition à modifier : rien n&apos;entre dans l&apos;agenda avant que tu l&apos;aies
          vérifiée.
        </p>
        <p className="cluster tiny">
          {weekStart > thisWeek && <Link href={`/sport/conseils?semaine=${addDays(weekStart, -7)}${filters}`}>← Semaine précédente</Link>}
          <Link href={`/sport/conseils?semaine=${addDays(weekStart, 7)}${filters}`}>Semaine suivante →</Link>
        </p>
      </div>

      <SportOverviewTabs current="conseils" />

      {!view.enabled ? (
        <Panel id="option" title="Conseils coupés" span={12}>
          <Empty>
            Les conseils d&apos;entraînement sont coupés. Active-les dans <Link href="/sport/plan#jours">Sport › Plan</Link> (« Proposer une
            semaine d&apos;entraînement ») : ils sont calculés sur place, sans IA.
          </Empty>
        </Panel>
      ) : (
        <CoachContent view={view} days={days} allowed={allowed} weekStart={weekStart} />
      )}
    </div>
  );
}

async function CoachContent({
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
  const [routines, templates, calendars, planned] = await Promise.all([
    listRoutines(pool),
    listRunTemplates(pool),
    listCalendars(pool),
    listPlannedSessions(pool, { from: weekStart, to: addDays(weekStart, 6) }),
  ]);
  const canWrite = calendars.some((c) => c.writable && c.syncEnabled);
  const { proposal, ai } = view;
  const upcoming = planned.filter((p) => p.state === "upcoming");

  return (
    <div className="g">
      <Panel id="proposition" title="Proposition" span={8} aside={<b>{proposal.suggestions.length} à vérifier</b>}>
        <div className="stack">
          <form className="cluster" method="get" action="/sport/conseils">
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
              Sur place, par des règles écrites, sans IA ni appel payant. Le sport et la santé ne partent chez aucun fournisseur, et les
              données de Strava ne nourrissent jamais une IA : aucune voie IA n&apos;est conforme.
              {ai.aiConfigured ? " L'IA réglée ailleurs dans SYLAS n'est pas utilisée ici." : ""}
              {ai.budget === "exhausted" ? " Budget de l'IA épuisé ce mois-ci : sans effet ici." : ""} La forme du jour n&apos;est pas lue :
              le matin même, la version allégée est proposée si tu l&apos;as activée.
            </p>
          </div>
        </div>
      </Panel>

      <Panel id="deja" title="Déjà prévu cette semaine" span={12} aside={<Link href="/sport/planifier">Planifier</Link>}>
        {upcoming.length === 0 ? (
          <Empty>Aucune séance prévue cette semaine.</Empty>
        ) : (
          <ul className="list" style={{ gap: 6 }}>
            {upcoming.map((p) => (
              <li key={p.workoutId} className="row">
                <span>{p.name}</span>
                <span className="mono tiny muted">
                  {dayLabel(localDate(p.start))} à {localTime(p.start)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
