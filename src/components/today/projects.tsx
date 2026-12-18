import Link from "next/link";
import type { CSSProperties } from "react";
import { Empty, Panel } from "../hud";
import type { Bubbles } from "@/lib/today";

export type ProjectCard = {
  id: string;
  label: string;
  color: string | null;
  bubbles: Bubbles;
  metrics: { label: string; value: number; unit: string | null; trend: "up" | "down" | "flat" | null }[];
  hubOpen: number;
  connected: boolean;
};

const TREND = { up: "en hausse", down: "en baisse", flat: "stable" } as const;

/**
 * Les projets (une carte par casquette professionnelle), avec les bulles
 * qu'Alex a définies : rouge pour aujourd'hui, jaune pour plus tard, bleu
 * pour un rendez-vous de la semaine, vert quand tout est en ordre. Les
 * chiffres viennent de l'application branchée au méga hub ; sans elle, la
 * carte le dit au lieu d'inventer.
 */
export function ProjectsPanel({ projects, full = false }: { projects: ProjectCard[]; full?: boolean }) {
  return (
    <Panel id="projets" title="Projets" span={12} aside={full ? <b>{projects.length}</b> : <Link href="/hub">Tout voir</Link>}>
      {projects.length === 0 ? (
        <Empty>Aucun projet. Couple, Famille, Amis, Foyer et Vacances restent des catégories de l&apos;agenda.</Empty>
      ) : (
        <ul className="projects">
          {projects.map((p) => (
            <li key={p.id} data-hat={p.id} style={p.color ? ({ "--chip": p.color } as CSSProperties) : undefined}>
              <h3>
                {/* Le lien couvre toute la carte (CSS) : un clic n'importe où ouvre la fenêtre du projet. */}
                <Link href={`/projets/${p.id}`} className="card-link">
                  {p.label}
                </Link>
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
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
