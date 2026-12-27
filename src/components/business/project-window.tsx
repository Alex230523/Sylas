import Link from "@/components/link";
import type { CSSProperties } from "react";
import { HISTORY_LABELS, HISTORY_RANGES, type HistoryRange } from "@/domains/business/format";
import { localDate } from "@/lib/time";
import { signed } from "@/domains/business/project-card";
import { Empty } from "../hud";
import { SwitchButtons, Switcher, TabButtons, TabSwitcher } from "../switcher";
import { DocumentsBlock, CommunicationBlock, PayoutMonthsBlock, RoadmapBlock, SinceVisitBlock, TechBlock } from "./project-extras";
import { formatDay, formatTime } from "../format";
import { ProjectDescription, ProjectSettingsControls, WindowOpened } from "./forms";
import { PayoutsBlock } from "./project-payouts";
import { AllowancesBlock, ClubChips, ClubIndicators } from "./project-club";
import { ClubFinanceBlock } from "./project-club-finance";
import { ActivityIndicators, ActivityPanels, activityLine } from "./project-app-activity";
import type { ProjectWindowData } from "@/server/project-window";

/**
 * Le contenu d'une fenêtre de projet (lot 14B) : à faire et rappels, chiffres
 * des applications et leur évolution, les notes du projet, puis les blocs propres au projet —
 * défraiements et financements du club, versements de la société. Rendu
 * tel quel dans la page `/projets/[id]` et dans la fenêtre d'Aujourd'hui.
 */
export function ProjectWindow({ data, asPage }: { data: ProjectWindowData; asPage: boolean }) {
  const Title = asPage ? "h1" : "h2";
  const { context } = data;
  const ranges = (Object.keys(HISTORY_RANGES) as HistoryRange[]).map((r) => ({ id: r, label: HISTORY_LABELS[r] }));
  const hasHistory = data.kpis.some((k) => k.since);
  const activity = data.activity;
  const hasFinances = Boolean(data.allowances || data.funding || data.payouts);
  // Les onglets filtrent la même page : « Vue d'ensemble » montre tout, les autres un seul sujet.
  const tabs = [
    { id: "ensemble", label: "Vue d'ensemble" },
    { id: "taches", label: "Tâches", count: data.todo.length },
    ...(data.mails || data.threads
      ? [
          {
            id: "communication",
            label: "Communication",
            count: data.mailsTotal + (data.threads ? data.threads.directTotal + data.threads.groupsTotal : 0),
          },
        ]
      : []),
    ...(data.documents ? [{ id: "documents", label: "Documents", count: data.documentsTotal }] : []),
    ...(data.notes ? [{ id: "notes", label: "Notes", count: data.notesTotal }] : []),
    ...(hasFinances ? [{ id: "finances", label: "Finances" }] : []),
  ];
  return (
    <TabSwitcher initial="ensemble">
      <Switcher initial={data.range}>
        <div
          className="project-window"
          data-kind={activity ? "app" : undefined}
          style={context.color ? ({ "--chip": context.color } as CSSProperties) : undefined}
        >
          <WindowOpened contextId={context.id} focusId={data.focus ? `pw-action-${data.focus}` : null} />
          {/* Plan unique 30 : en-tête teinté sur toute la largeur — identité, indicateurs d'en-tête, liens du projet. */}
          <header className="pw-head">
            <span className="pw-badge" aria-hidden="true">
              {context.label.slice(0, 1).toUpperCase()}
            </span>
            <div className="pw-id">
              <Title id="pw-title">{context.label}</Title>
              <p className="pw-sub">
                {[
                  data.profile,
                  // Plan unique 33 : une application vendue dit son domaine, la lecture du hub et sa dernière version.
                  ...(activity ? activityLine(activity) : []),
                  activity
                    ? null
                    : data.appsConnected
                      ? `${data.appsConnected} application${data.appsConnected > 1 ? "s" : ""} branchée${data.appsConnected > 1 ? "s" : ""}`
                      : "Aucune application branchée",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <ProjectDescription contextId={context.id} description={data.settings.description} />
              {data.links.length > 0 && (
                <p className="pw-links">
                  {data.links.map((l, i) => (
                    <span key={l.href}>
                      {i > 0 && " · "}
                      {l.external ? (
                        <a href={l.href} target="_blank" rel="noopener noreferrer">
                          {l.label}
                          <span className="sr"> (nouvel onglet)</span>
                        </a>
                      ) : (
                        <Link href={l.href}>{l.label}</Link>
                      )}
                    </span>
                  ))}
                </p>
              )}
            </div>
            <div className="pw-head-side">
              {data.club ? (
                <ClubChips club={data.club} nextEvent={data.nextEvent} />
              ) : (
                <p className="pw-chip">
                  <span className="tiny">Prochain rendez-vous</span>
                  {data.nextEvent ? (
                    <Link href={data.nextEvent.href}>
                      {data.nextEvent.title} · {formatDay(localDate(new Date(data.nextEvent.start)))}, {formatTime(data.nextEvent.start)}
                    </Link>
                  ) : (
                    <span>aucun d&apos;ici 60 jours</span>
                  )}
                </p>
              )}
              <ProjectSettingsControls
                contextId={context.id}
                status={data.settings.status}
                favorite={data.settings.favorite}
                asPage={asPage}
              />
            </div>
          </header>

          <div className="pw-content">
            <TabButtons label={`Parties de ${context.label}`} options={tabs} />

            <div className="pw-tab" data-tabs="ensemble">
              <SinceVisitBlock data={data} />
            </div>

            <div className="pw-tab" data-tabs="ensemble taches">
              <section aria-labelledby="pw-todo" className="pw-section">
                <h3 id="pw-todo">À faire, rappels et renouvellements</h3>
                {data.todo.length === 0 ? <Empty>Rien d&apos;ouvert pour ce projet.</Empty> : <TodoTable data={data} />}
              </section>
            </div>

            {data.club && (
              <div className="pw-tab" data-tabs="ensemble">
                <ClubIndicators club={data.club} />
              </div>
            )}

            <div className="pw-tab" data-tabs="ensemble">
              <section aria-labelledby="pw-kpis" className="pw-section">
                <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                  <h3 id="pw-kpis">Indicateurs</h3>
                  {hasHistory && <SwitchButtons label="Évolution sur" options={ranges} />}
                </div>
                {activity ? (
                  <ActivityIndicators activity={activity} />
                ) : (
                  <ul className="pw-kpis">
                    {data.indicators.map((ind) =>
                      ind.kind === "app" ? <AppIndicator key={ind.kpi.key} k={ind.kpi} /> : <CountIndicator key={ind.key} ind={ind} />,
                    )}
                  </ul>
                )}
                {!activity && data.kpis.length === 0 && (
                  <p className="tiny soft">
                    {data.appsConnected
                      ? "L'application n'envoie pas encore de chiffres : ces indicateurs sont ceux que SYLAS compte lui-même."
                      : "Aucune application branchée (Réglages › Applications) : ces indicateurs sont ceux que SYLAS compte lui-même."}
                  </p>
                )}
              </section>
            </div>

            {activity && (
              <div className="pw-tab" data-tabs="ensemble">
                <ActivityPanels data={data} />
              </div>
            )}
            {data.tech.length > 0 && (
              <div className="pw-tab" data-tabs="ensemble">
                <TechBlock data={data} />
              </div>
            )}
            {data.notes && (
              <>
                <div className="pw-tab" data-tabs="ensemble">
                  <RoadmapBlock data={data} id="pw-roadmap" />
                  <NotesBlock data={data} />
                </div>
                {/* L'onglet Notes : la même chose, dépliée (un bloc replié n'aurait pas de sens seul à l'écran). */}
                <div className="pw-tab" data-tabs="notes">
                  <RoadmapBlock data={data} id="pw-roadmap-notes" />
                  <NotesBlock data={data} unfolded />
                </div>
              </>
            )}
            {(data.mails || data.threads) && (
              <div className="pw-tab" data-tabs="communication">
                <CommunicationBlock data={data} />
              </div>
            )}
            {data.documents && (
              <div className="pw-tab" data-tabs="documents">
                <DocumentsBlock data={data} />
              </div>
            )}
            {hasFinances && (
              <div className="pw-tab" data-tabs="ensemble finances">
                {data.allowances && <AllowancesBlock data={data} />}
                {data.funding && <ClubFinanceBlock data={data} isClub={data.club !== null} />}
                {data.payoutMonths && <PayoutMonthsBlock data={data} />}
                {data.payouts && <PayoutsBlock data={data} />}
              </div>
            )}
          </div>
        </div>
      </Switcher>
    </TabSwitcher>
  );
}

/**
 * Quoi / Échéance / Source / État. L'état est calculé et dit en mots ; la source mène à son origine
 * (liste de tâches, page de l'application). Sur téléphone, chaque ligne devient un petit bloc lisible.
 */
function TodoTable({ data }: { data: ProjectWindowData }) {
  return (
    <div className="table-wrap pw-table-wrap">
      <table className="table pw-todo">
        <thead>
          <tr>
            <th scope="col">Quoi</th>
            <th scope="col">Échéance</th>
            <th scope="col">Source</th>
            <th scope="col">État</th>
          </tr>
        </thead>
        <tbody>
          {data.todo.map((t) => (
            <tr key={t.key}>
              <td data-label="Quoi">
                {t.external ? (
                  <a href={t.href} target="_blank" rel="noopener noreferrer">
                    {t.title}
                    <span className="sr"> (nouvel onglet)</span>
                  </a>
                ) : (
                  <Link href={t.href}>{t.title}</Link>
                )}
              </td>
              <td data-label="Échéance" className="mono">
                {t.dueOn ? `${formatDay(t.dueOn)}${t.dueTime ? ` ${t.dueTime}` : ""}` : "—"}
              </td>
              <td data-label="Source" className="soft">
                {t.sourceHref ? (
                  t.sourceExternal ? (
                    <a href={t.sourceHref} target="_blank" rel="noopener noreferrer">
                      {t.source}
                      <span className="sr"> (nouvel onglet)</span>
                    </a>
                  ) : (
                    <Link href={t.sourceHref}>{t.source}</Link>
                  )
                ) : (
                  t.source
                )}
              </td>
              <td data-label="État">
                <span className="pw-state" data-tone={t.state.tone}>
                  {t.state.label}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const RANGE_IDS = Object.keys(HISTORY_RANGES) as HistoryRange[];

function AppIndicator({ k }: { k: ProjectWindowData["kpis"][number] }) {
  return (
    <li>
      <span className="tiny soft">{k.label}</span>
      <strong className="mono">
        {k.value.toLocaleString("fr-BE")}
        {k.unit ? ` ${k.unit}` : ""}
      </strong>
      {RANGE_IDS.map((id) => {
        const r = k.ranges[id];
        return (
          <div key={id} data-when={id} className="stack" style={{ gap: 4 }}>
            {r.delta !== null ? (
              <span className="tiny">
                {signed(r.delta)}
                {r.percent !== null && ` (${signed(r.percent)} %)`} sur {HISTORY_LABELS[id]}
              </span>
            ) : (
              <span className="tiny soft">
                {k.since ? `Pas d'écart : historique depuis le ${formatDay(k.since)}` : "Pas encore d'historique"}
              </span>
            )}
            {r.points && (
              <svg viewBox="0 0 200 36" preserveAspectRatio="none" className="pw-spark" aria-hidden="true">
                <polyline points={r.points} fill="none" />
              </svg>
            )}
          </div>
        );
      })}
      <span className="tiny soft">selon {k.app}</span>
    </li>
  );
}

function CountIndicator({ ind }: { ind: Extract<ProjectWindowData["indicators"][number], { kind: "count" }> }) {
  return (
    <li>
      <span className="tiny soft">{ind.label}</span>
      <strong className="mono">
        {ind.href ? <Link href={ind.href}>{ind.value.toLocaleString("fr-BE")}</Link> : ind.value.toLocaleString("fr-BE")}
      </strong>
      <span className="tiny soft">{ind.note}</span>
    </li>
  );
}

/** Les notes du projet, sous les indicateurs et repliées : on les ouvre quand on en a besoin. */
function NotesBlock({ data, unfolded = false }: { data: ProjectWindowData; unfolded?: boolean }) {
  const notes = data.notes!;
  const { context } = data;
  const body = (
    <>
      {notes.length === 0 ? (
        <Empty>Pas encore de note pour ce projet.</Empty>
      ) : (
        <ul className="pw-notes">
          {notes.map((n) => (
            <li key={n.id}>
              <Link href={`/notes/${n.id}`}>{n.title}</Link>
              {n.pinned && <span className="chip">Épinglée</span>}
              {n.excerpt && <span className="tiny soft pw-note-excerpt">{n.excerpt}</span>}
            </li>
          ))}
        </ul>
      )}
      <p className="tiny">
        <Link href={`/notes?projet=${context.id}`}>
          {data.notesTotal > notes.length ? `Les ${data.notesTotal} notes de ${context.label}` : `Notes de ${context.label}`}
        </Link>{" "}
        · écris une nouvelle note là-bas, elle sera rangée dans ce projet.
      </p>
    </>
  );
  // Dans l'onglet Notes, la liste est le sujet de l'écran : elle n'est pas repliée.
  if (unfolded)
    return (
      <section aria-labelledby="pw-notes-tab" className="pw-section">
        <h3 id="pw-notes-tab">Notes ({data.notesTotal})</h3>
        {body}
      </section>
    );
  return (
    <details className="pw-section pw-fold">
      <summary>
        <h3 id="pw-notes">Notes ({data.notesTotal})</h3>
      </summary>
      {body}
    </details>
  );
}
