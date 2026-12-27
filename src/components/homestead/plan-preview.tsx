import Link from "@/components/link";
import { NETWORKS, NETWORK_SLUGS, type Network } from "@/domains/homestead/plan-format";
import type { PlanPreview as Preview } from "@/domains/homestead/plan-preview";

/** Les calques proposés sous l'aperçu : ceux de la maquette, dans l'ordre de la page Plan 3D. */
const LAYERS: readonly Network[] = ["power", "water", "heat"];

/**
 * Aperçu du plan sur la vue d'ensemble : le terrain vu du ciel (dessin à plat, sans script), puis un lien
 * par calque vers le plan en volume. Le dessin se lit aussi en une phrase (`summary`).
 */
export function PlanPreview({ preview }: { preview: Preview }) {
  return (
    <div className="plan-preview">
      <Link href="/homestead/plan" className="plan-preview-map" aria-label={`Ouvrir le plan 3D. ${preview.summary}`}>
        <svg viewBox={preview.viewBox} role="img" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
          <polygon className="plan-preview-terrain" points={preview.terrain} />
          {preview.parts.map((p) => (
            <polygon key={p.id} className="plan-preview-part" data-group={p.group} points={p.points} />
          ))}
          {preview.lines.map((l) => (
            <polyline
              key={l.id}
              className="plan-preview-line"
              points={l.points}
              stroke={l.color}
              strokeWidth={l.width * 0.6}
              strokeDasharray={l.dash ?? undefined}
            />
          ))}
        </svg>
      </Link>
      <nav className="cluster" aria-label="Calques du plan">
        {LAYERS.map((n) => (
          <Link key={n} className="btn small" href={`/homestead/plan?vue=${NETWORK_SLUGS[n]}`}>
            {NETWORKS[n].label}
            <span className="tiny muted">
              {" "}
              · {preview.networks[n]} tracé{preview.networks[n] > 1 ? "s" : ""}
            </span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
