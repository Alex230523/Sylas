import Link from "@/components/link";
import type { CSSProperties } from "react";
import { formatAgo, formatDay, formatTime } from "../format";
import { SwitchButtons, Switcher } from "../switcher";
import { HISTORY_LABELS, HISTORY_RANGES, type HistoryRange } from "@/domains/business/format";
import { PROJECT_STATUS_LABELS } from "@/domains/business/project-arrange";
import { signed, sinceVisitParts } from "@/domains/business/project-card";
import { localDate } from "@/lib/time";
import type { ProjectCard } from "./projects";

const TREND = { up: "en hausse", down: "en baisse", flat: "stable" } as const;
const SOURCE_STATE: Record<string, string> = { error: "en erreur", needs_auth: "à réautoriser", never: "jamais lue" };
const RANGES = (Object.keys(HISTORY_RANGES) as HistoryRange[]).map((r) => ({ id: r, label: HISTORY_LABELS[r] }));

/**
 * La carte d'un projet (plan unique 29) : initiale colorée, nom et sous-titre — la seule cible qui ouvre
 * le projet —, bulles d'état, trois chiffres avec leur courbe et leur écart sur 7 jours, 1 mois ou 1 an,
 * ce qui a changé depuis la dernière visite, puis deux actions qui mènent ailleurs. Rien ne recouvre plus
 * la carte entière : chaque bouton s'ouvre seul.
 */
export function ProjectCardItem({ p, full }: { p: ProjectCard; full: boolean }) {
  return (
    <li data-hat={p.id} style={p.color ? ({ "--chip": p.color } as CSSProperties) : undefined}>
      <div className="pc-head">
        <span className="pc-initial" aria-hidden="true">
          {p.label.slice(0, 1).toUpperCase()}
        </span>
        <div className="pc-id">
          <h3>
            {/* Le lien s'étend sur l'en-tête (initiale, nom, sous-titre), pas au-delà. */}
            <Link href={`/projets/${p.id}`} className="card-link">
              {p.label}
            </Link>
            {p.favorite && (
              <span className="pilot-star">
                {" "}
                ★<span className="sr"> (favori)</span>
              </span>
            )}
            {p.status !== "active" && <span className="pilot-status"> {PROJECT_STATUS_LABELS[p.status]}</span>}
          </h3>
          <p className="tiny soft pc-sub">{p.subtitle}</p>
        </div>
      </div>
      <Bubbles p={p} />
      <Figures p={p} />
      <SinceVisitLine p={p} />
      {p.hubOpen > 0 && (
        <p className="tiny">
          {p.hubOpen} ouvert{p.hubOpen > 1 ? "s" : ""} dans l&apos;application
        </p>
      )}
      {p.actions.length > 0 && (
        <div className="pc-actions">
          {p.actions.map((a) => (
            <Link key={a.href} href={a.href} className="btn small">
              {a.label}
            </Link>
          ))}
        </div>
      )}
      {full && <Pilotage p={p} />}
    </li>
  );
}

function Bubbles({ p }: { p: ProjectCard }) {
  return (
    <p className="bubbles">
      {p.bubbles.red > 0 && (
        <span className="bubble" data-tone="red">
          {p.bubbles.red}
          <span className="sr"> pour aujourd&apos;hui ou en retard</span>
        </span>
      )}
      {p.bubbles.yellow > 0 && (
        <span className="bubble" data-tone="yellow">
          {p.bubbles.yellow}
          <span className="sr"> à faire, pas urgent</span>
        </span>
      )}
      {p.bubbles.blue > 0 && (
        <span className="bubble" data-tone="blue">
          {p.bubbles.blue}
          <span className="sr"> rendez-vous cette semaine</span>
        </span>
      )}
      {p.bubbles.ok && (
        <span className="bubble" data-tone="green">
          ✓<span className="sr"> tout est en ordre</span>
        </span>
      )}
    </p>
  );
}

/**
 * Les chiffres et leur évolution. Toutes les périodes sont rendues par le serveur ; le choix 7 jours,
 * 1 mois, 1 an ne fait que montrer l'une d'elles (`Switcher`), sans rien relire ni quitter la page.
 */
function Figures({ p }: { p: ProjectCard }) {
  if (!p.metrics.length) {
    // Sans application, le sous-titre le dit déjà.
    return p.connected ? <p className="tiny soft">Aucun chiffre envoyé pour l&apos;instant.</p> : null;
  }
  const history = p.metrics.some((m) => m.since);
  return (
    <Switcher initial="1m">
      <dl className="pc-figures">
        {p.metrics.map((m) => (
          <div key={m.label}>
            <dt>{m.label}</dt>
            <dd className="pc-value mono">
              {m.value.toLocaleString("fr-BE")}
              {m.unit ? ` ${m.unit}` : ""}
            </dd>
            {RANGES.map(({ id, label }) => {
              const r = m.ranges[id];
              return (
                <dd key={id} data-when={id} className="pc-trend">
                  {r.points ? (
                    <svg viewBox="0 0 200 36" preserveAspectRatio="none" className="pc-spark" aria-hidden="true">
                      <polyline points={r.points} fill="none" />
                    </svg>
                  ) : (
                    <span className="pc-spark" />
                  )}
                  <span className="tiny">
                    {r.change ? (
                      <>
                        {signed(r.change.delta)}
                        {r.change.percent !== null && ` (${signed(r.change.percent)} %)`}
                        <span className="sr"> sur {label}</span>
                      </>
                    ) : (
                      <span className="soft">
                        {m.since
                          ? `pas d'écart : historique depuis le ${formatDay(m.since)}`
                          : m.trend
                            ? `${TREND[m.trend]}, selon l'application`
                            : "pas encore d'historique"}
                      </span>
                    )}
                  </span>
                </dd>
              );
            })}
          </div>
        ))}
      </dl>
      {history && <SwitchButtons label={`Période des chiffres de ${p.label}`} options={RANGES} />}
    </Switcher>
  );
}

/** Ce qui a changé depuis la dernière ouverture du projet : première visite, rien de neuf, ou la liste. */
function SinceVisitLine({ p }: { p: ProjectCard }) {
  if (!p.sinceVisit) return <p className="tiny soft pc-since">Première visite : rien à comparer pour l&apos;instant.</p>;
  const parts = sinceVisitParts(p.sinceVisit);
  const when = `ta dernière visite (${formatAgo(p.sinceVisit.seenAt)})`;
  return (
    <p className="tiny pc-since">
      {parts.length ? (
        <>
          Depuis {when} : {parts.join(", ")}.
        </>
      ) : (
        <span className="soft">Rien de neuf depuis {when}.</span>
      )}
    </p>
  );
}

/** Le pilotage d'un projet (plan unique 28, vue complète de /hub), en lignes courtes. */
function Pilotage({ p }: { p: ProjectCard }) {
  return (
    <dl className="pilot">
      <div>
        <dt>Prochaine action</dt>
        <dd>
          {p.nextAction ? (
            <Link href={p.nextAction.href}>
              {p.nextAction.title}
              {p.nextAction.dueOn ? ` · ${formatDay(p.nextAction.dueOn)}` : ""}
            </Link>
          ) : (
            <span className="soft">aucune tâche ouverte</span>
          )}
        </dd>
      </div>
      <div>
        <dt>Prochain rendez-vous</dt>
        <dd>
          {p.nextEvent ? (
            <Link href={p.nextEvent.href}>
              {p.nextEvent.title} · {formatDay(localDate(new Date(p.nextEvent.start)))}, {formatTime(p.nextEvent.start)}
            </Link>
          ) : (
            <span className="soft">aucun d&apos;ici 90 jours</span>
          )}
        </dd>
      </div>
      {p.waiting && (
        <div>
          <dt>On attend</dt>
          <dd>
            <Link href={p.waiting.href}>
              {p.waiting.who} · {p.waiting.title}
            </Link>
            {p.waiting.others > 0 && <span className="soft"> (+ {p.waiting.others})</span>}
          </dd>
        </div>
      )}
      <div>
        <dt>Lié</dt>
        <dd>
          <Link href={`/mails?vue=tout&casquette=${p.id}`}>
            {p.counts.mails} mail{p.counts.mails > 1 ? "s" : ""} à traiter
          </Link>
          {" · "}
          <Link href={`/documents?contexte=${p.id}`}>
            {p.counts.documents} document{p.counts.documents > 1 ? "s" : ""}
          </Link>
          {" · "}
          <Link href={`/contacts?contexte=${p.id}`}>
            {p.counts.contacts} contact{p.counts.contacts > 1 ? "s" : ""}
          </Link>
        </dd>
      </div>
      {/* Sans application branchée, le sous-titre le dit déjà : pas de doublon. */}
      {p.sources.length > 0 && (
        <div>
          <dt>Chiffres</dt>
          <dd className="soft">
            {p.sources
              .map((s) =>
                SOURCE_STATE[s.status]
                  ? `${s.label} ${SOURCE_STATE[s.status]} : ${s.lastSuccessAt ? `derniers chiffres lus ${formatAgo(s.lastSuccessAt)}` : "chiffres indisponibles"}`
                  : `${s.label}, lus ${formatAgo(s.lastSuccessAt)}`,
              )
              .join(" · ")}
          </dd>
        </div>
      )}
    </dl>
  );
}
