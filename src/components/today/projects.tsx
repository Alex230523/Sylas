import Link from "next/link";
import type { CSSProperties } from "react";
import { Empty, Panel } from "../hud";
import { formatAgo, formatDay, formatTime } from "../format";
import { localDate } from "@/lib/time";
import { PROJECT_STATUS_LABELS, type ProjectFilter, type ProjectOrder } from "@/domains/business/project-arrange";
import type { Bubbles } from "@/lib/today";
import type { ProjectStatus } from "@/domains/business/project-arrange";

export type ProjectCard = {
  id: string;
  label: string;
  color: string | null;
  bubbles: Bubbles;
  metrics: { label: string; value: number; unit: string | null; trend: "up" | "down" | "flat" | null }[];
  hubOpen: number;
  connected: boolean;
  /** Plan unique 28 : de quoi piloter le projet (vue complète de /hub). */
  status: ProjectStatus;
  favorite: boolean;
  nextAction: { title: string; dueOn: string | null; href: string } | null;
  nextEvent: { title: string; start: string; href: string } | null;
  waiting: { who: string; title: string; others: number; href: string } | null;
  counts: { mails: number; documents: number; contacts: number };
  /** Dernière modification d'un élément du projet (ISO) ; prochaine échéance (AAAA-MM-JJ). */
  lastActivity: string | null;
  nextDeadline: string | null;
  /** D'où viennent les chiffres : l'application, son état et sa dernière lecture réussie. */
  sources: { label: string; status: string; lastSuccessAt: string | null }[];
};

const TREND = { up: "en hausse", down: "en baisse", flat: "stable" } as const;

/**
 * Les projets (une carte par casquette professionnelle), avec les bulles
 * qu'Alex a définies : rouge pour aujourd'hui, jaune pour plus tard, bleu
 * pour un rendez-vous de la semaine, vert quand tout est en ordre. Les
 * chiffres viennent de l'application branchée au méga hub ; sans elle, la
 * carte le dit au lieu d'inventer.
 */
const FILTER_LABELS: Record<ProjectFilter, string> = {
  actifs: "Actifs",
  "en-attente": "En attente",
  archives: "Archivés",
  favoris: "Favoris",
  tous: "Tous",
};
const ORDER_LABELS: Record<ProjectOrder, string> = { echeance: "Prochaine échéance", activite: "Activité récente" };
const SOURCE_STATE: Record<string, string> = { error: "en erreur", needs_auth: "à réautoriser", never: "jamais lue" };

/** Les commandes de la vue complète (/hub) : statut et tri, dans l'adresse (le détail d'un projet les garde). */
export type PilotageControls = {
  filter: ProjectFilter;
  order: ProjectOrder;
  /** Total de projets toutes vues confondues, pour dire combien sont cachés par le filtre. */
  total: number;
  href: (patch: { projets?: ProjectFilter; ordre?: ProjectOrder }) => string;
};

export function ProjectsPanel({
  projects,
  full = false,
  controls,
}: {
  projects: ProjectCard[];
  full?: boolean;
  controls?: PilotageControls;
}) {
  return (
    <Panel id="projets" title="Projets" span={12} aside={full ? <b>{projects.length}</b> : <Link href="/hub">Tout voir</Link>}>
      {controls && (
        <div className="stack" style={{ gap: 8, marginBottom: 12 }}>
          <nav className="tabs pilot-tabs" aria-label="Projets à montrer">
            {(Object.keys(FILTER_LABELS) as ProjectFilter[]).map((f) => (
              <Link key={f} href={controls.href({ projets: f })} aria-current={f === controls.filter ? "page" : undefined}>
                {FILTER_LABELS[f]}
              </Link>
            ))}
          </nav>
          <p className="tiny soft">
            Trier par :{" "}
            {(Object.keys(ORDER_LABELS) as ProjectOrder[]).map((o, i) => (
              <span key={o}>
                {i > 0 && " · "}
                {o === controls.order ? (
                  <b aria-current="true">{ORDER_LABELS[o]}</b>
                ) : (
                  <Link href={controls.href({ ordre: o })}>{ORDER_LABELS[o]}</Link>
                )}
              </span>
            ))}
            {" · "}Un projet est une casquette (Tigerstorm, Prêt…) ; les listes de tâches sont dans{" "}
            <Link href="/taches/projets">Tâches › Projets</Link>.
          </p>
        </div>
      )}
      {projects.length === 0 ? (
        <Empty>
          {controls && controls.total > 0
            ? `Aucun projet dans « ${FILTER_LABELS[controls.filter]} ».`
            : "Aucun projet. Couple, Famille, Amis, Foyer et Vacances restent des catégories de l'agenda."}
        </Empty>
      ) : (
        <ul className="projects">
          {projects.map((p) => (
            <li key={p.id} data-hat={p.id} style={p.color ? ({ "--chip": p.color } as CSSProperties) : undefined}>
              <h3>
                {/* Le lien couvre toute la carte (CSS) : un clic n'importe où ouvre la fenêtre du projet. */}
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
              {p.metrics.length > 0 ? (
                <dl className="kpis">
                  {p.metrics.map((m) => (
                    <div key={m.label}>
                      <dt>{m.label}</dt>
                      <dd>
                        {m.value.toLocaleString("fr-BE")}
                        {m.unit ? ` ${m.unit}` : ""}
                        {m.trend && <span className="tiny soft"> · {TREND[m.trend]}</span>}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="tiny soft">
                  {p.connected ? "Aucun chiffre envoyé pour l'instant." : "Chiffres : application pas encore branchée."}
                </p>
              )}
              {p.hubOpen > 0 && (
                <p className="tiny">
                  {p.hubOpen} ouvert{p.hubOpen > 1 ? "s" : ""} dans l&apos;application
                </p>
              )}
              {full && <Pilotage p={p} />}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** Le pilotage d'un projet, en lignes courtes ; chaque lien passe au-dessus du lien de la carte. */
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
      {/* Sans application branchée, la carte le dit déjà au-dessus : pas de doublon. */}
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
