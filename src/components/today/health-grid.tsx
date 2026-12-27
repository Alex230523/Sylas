"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { formatHours } from "@/domains/health/measures";
import type { HealthTile } from "@/lib/health-tiles";
import type { SportPeriod } from "@/lib/today";

/**
 * Ce que la page envoie au navigateur pour « Santé générale » (plan unique 12).
 * Verrouillé, AUCUNE valeur ne part : seulement le nombre de mesures suivies.
 * Ouvert (reconfirmation de moins de 30 minutes, vérifiée par le serveur), les
 * tuiles et l'heure où la zone se referme.
 */
export type HealthView =
  | { state: "open"; closesAt: string; tiles: Record<SportPeriod, HealthTile[]> }
  /** `total` et `labels` : les tuiles choisies par Alex (leur nombre, leurs noms), jamais une valeur. */
  | { state: "locked"; tracked: number; total: number; labels: string[] }
  | { state: "error" };

const COMPARED: Record<SportPeriod, string> = { semaine: "la semaine d'avant", mois: "le mois d'avant", annee: "l'année d'avant" };

const number = (value: number, tile: HealthTile) => value.toLocaleString("fr-BE", { maximumFractionDigits: tile.digits === 1 ? 1 : 0 });

function valueText(tile: HealthTile, value: number): string {
  return tile.kind === "sleep" ? formatHours(value) : `${number(value, tile)} ${tile.unit}`;
}

function deltaText(tile: HealthTile, delta: number): string {
  if (delta === 0) return "stable";
  const sign = delta > 0 ? "+" : "−";
  const size = Math.abs(delta);
  return tile.kind === "sleep"
    ? `${sign} ${Math.round(size * 60)} min`
    : `${sign} ${number(size, tile)} ${tile.unit === "%" ? "pt" : tile.unit}`;
}

/** La grille 3 × 2, ou le résumé protégé. La zone se referme seule à l'heure dite, sans attendre un rechargement. */
export function HealthGrid({ health, period }: { health: HealthView; period: SportPeriod }) {
  const router = useRouter();
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (health.state !== "open") return;
    const timer = setTimeout(
      () => {
        setExpired(true);
        // La page se relit : le serveur, qui voit la zone fermée, n'envoie plus aucune valeur.
        router.refresh();
      },
      Math.max(0, Date.parse(health.closesAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [health, router]);

  if (health.state === "error") {
    return (
      <div className="health-locked" role="alert">
        <p>Lecture des mesures impossible pour l&apos;instant (clé de chiffrement ou base).</p>
        <button type="button" className="btn small" onClick={() => router.refresh()}>
          Réessayer
        </button>
      </div>
    );
  }
  if (health.state === "locked" || expired) {
    return (
      <div className="health-locked">
        <p>
          <strong>{expired ? "La zone santé s'est refermée." : "Mesures protégées."}</strong>{" "}
          {health.state === "locked" && health.labels.length ? `Tes mesures (${health.labels.join(", ")})` : "Tes mesures"} s&apos;affichent
          après une reconfirmation de moins de 30 minutes.
        </p>
        {health.state === "locked" && (
          <p className="tiny soft">
            {health.tracked > 0
              ? `${health.tracked} mesure${health.tracked > 1 ? "s" : ""} sur ${health.total} reçue${health.tracked > 1 ? "s" : ""} ; rien n'est chargé tant que c'est fermé.`
              : "Aucune mesure reçue pour l'instant (Réglages › Sport pour brancher Apple Santé)."}
          </p>
        )}
        <ReconfirmIdentity label="Déverrouiller" />
      </div>
    );
  }

  const tiles = health.tiles[period];
  if (tiles.every((t) => t.value === null)) {
    return (
      <p className="empty">
        Aucune mesure sur cette période. <Link href="/reglages/sport">Brancher Apple Santé</Link>
      </p>
    );
  }
  return (
    <ul className="health-grid" aria-label="Santé générale">
      {tiles.map((tile) => (
        <li key={tile.kind} className="health-tile">
          <span className="health-label">{tile.label}</span>
          <span className="health-value">{tile.value === null ? "—" : valueText(tile, tile.value)}</span>
          <Spark points={tile.points.map((p) => p.value)} />
          <span className="tiny soft">
            {tile.value === null
              ? "Aucune mesure sur la période"
              : tile.from
                ? `Dernière mesure : ${tile.from}`
                : tile.delta === null
                  ? `Rien à comparer avec ${COMPARED[period]}`
                  : `${deltaText(tile, tile.delta)} par rapport à ${COMPARED[period]}`}
          </span>
          <span className="sr">
            Évolution : {tile.points.map((p) => `${p.label} ${p.value === null ? "sans mesure" : valueText(tile, p.value)}`).join(", ")}.
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Une petite courbe, coupée là où une période n'a pas de mesure (série incomplète). */
function Spark({ points }: { points: (number | null)[] }) {
  const values = points.filter((v): v is number => v !== null);
  if (values.length < 2) return <svg className="health-spark" viewBox="0 0 160 32" aria-hidden="true" focusable="false" />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = 160 / Math.max(1, points.length - 1);
  const segments: string[][] = [[]];
  points.forEach((v, i) => {
    if (v === null) {
      if (segments.at(-1)!.length) segments.push([]);
      return;
    }
    segments.at(-1)!.push(`${Math.round(i * step)},${Math.round(28 - ((v - min) / span) * 24)}`);
  });
  return (
    <svg className="health-spark" viewBox="0 0 160 32" aria-hidden="true" focusable="false">
      {segments
        .filter((s) => s.length)
        .map((s, i) =>
          s.length === 1 ? (
            <circle key={i} cx={s[0]!.split(",")[0]} cy={s[0]!.split(",")[1]} r="2" fill="currentColor" />
          ) : (
            <polyline
              key={i}
              points={s.join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ),
        )}
    </svg>
  );
}
