"use client";

import { formatCents } from "@/domains/finances/format";
import { breakdownByPart, networkTotals, type FlowLite } from "@/domains/homestead/plan-calc";
import { rigoleSlope } from "@/domains/homestead/plan-geometry";
import {
  amountLabel,
  HEAT_KIND_IDS,
  HEAT_KINDS,
  levelName,
  LINE_KINDS,
  lineKindsOf,
  NETWORKS,
  type Network,
} from "@/domains/homestead/plan-format";
import type { PlanView } from "@/domains/homestead/plan-view";
import { submitHandler } from "../../forms";
import { api } from "../../use-api";

/**
 * Cadre de gauche d'une vue « réseau » (lot 10) : les totaux du homestead,
 * puis le détail partie par partie — un bâtiment se déplie niveau par niveau,
 * pièce par pièce. La légende des lignes est écrite (jamais la couleur seule),
 * les rigoles qui remontent sont signalées, et la vue Chaleur compare les
 * chauffages envisagés.
 */
type Run = (work: () => Promise<unknown>, success?: string) => Promise<boolean>;

function realValue(view: PlanView, flowId: string): number | null {
  const real = view.flowReal[flowId];
  if (!real) return null;
  const n = Number(real.state);
  return Number.isFinite(n) ? n : null;
}

export function NetworkPanel({
  network,
  view,
  selectedId,
  onSelect,
  run,
  busy,
}: {
  network: Network;
  view: PlanView;
  selectedId: string | null;
  onSelect: (id: string) => void;
  run: Run;
  busy: boolean;
}) {
  const flows: FlowLite[] = view.flows.map((f) => ({ ...f, real: realValue(view, f.id) }));
  const totals = networkTotals(flows, network);
  const rows = breakdownByPart(flows, view.parts, network);
  const kinds = lineKindsOf(network);
  const lines = view.lines.filter((l) => l.network === network);
  const unit = NETWORKS[network].unit;
  return (
    <aside className="plan-side" aria-label={`Réseau : ${NETWORKS[network].label}`}>
      <h2 className="plan-side-title">{NETWORKS[network].label}</h2>
      <p className="tiny muted">Par jour, d&apos;après les estimations (et les capteurs quand ils existent).</p>
      <dl className="plan-totals">
        <div>
          <dt>Produit</dt>
          <dd className="mono">{amountLabel(network, totals.produce)}</dd>
        </div>
        <div>
          <dt>Consommé</dt>
          <dd className="mono">{amountLabel(network, totals.consume)}</dd>
        </div>
        <div>
          <dt>Bilan</dt>
          <dd className={`mono${totals.balance < 0 ? " warn" : ""}`}>
            {totals.balance > 0 ? "+" : ""}
            {amountLabel(network, totals.balance)}
          </dd>
        </div>
        {totals.capacity > 0 && (
          <div>
            <dt>Réserve</dt>
            <dd className="mono">{amountLabel(network, totals.capacity)}</dd>
          </div>
        )}
        {totals.coveragePct !== null && (
          <div>
            <dt>Couvert par le homestead</dt>
            <dd className="mono">{totals.coveragePct} %</dd>
          </div>
        )}
        {totals.autonomyDays !== null && (
          <div>
            <dt>Autonomie sur réserve</dt>
            <dd className="mono">{totals.autonomyDays} j</dd>
          </div>
        )}
      </dl>

      <h3 className="plan-side-sub">Partie par partie</h3>
      {rows.length === 0 ? (
        <p className="tiny muted">Aucune estimation : ouvre une partie et ajoute ce qu&apos;elle consomme ou produit.</p>
      ) : (
        <ul className="list plan-breakdown">
          {rows.map((row) => (
            <li key={row.partId}>
              <button type="button" className="plan-row" aria-pressed={selectedId === row.partId} onClick={() => onSelect(row.partId)}>
                <span>{row.name}</span>
                <span className="mono tiny">{signed(row.produce, row.consume, unit)}</span>
              </button>
              {row.levels && (selectedId === row.partId || row.levels.some((l) => l.rooms.some((r) => r.partId === selectedId))) && (
                <ul className="list plan-breakdown-rooms">
                  {row.levels.map((level) => (
                    <li key={level.level}>
                      <p className="tiny muted">{levelName(level.level)}</p>
                      <ul className="list">
                        {level.rooms.map((room) => (
                          <li key={`${room.partId}-${room.name}`}>
                            <button
                              type="button"
                              className="plan-row"
                              aria-pressed={selectedId === room.partId && room.partId !== row.partId}
                              onClick={() => onSelect(room.partId)}
                            >
                              <span>{room.name}</span>
                              <span className="mono tiny">{signed(room.produce, room.consume, unit)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      <h3 className="plan-side-sub">Légende</h3>
      <ul className="list plan-legend">
        {kinds.map((k) => (
          <li key={k}>
            <svg width="28" height="8" aria-hidden="true">
              <line
                x1="0"
                y1="4"
                x2="28"
                y2="4"
                stroke={LINE_KINDS[k].color}
                strokeWidth={LINE_KINDS[k].width}
                strokeDasharray={LINE_KINDS[k].dash?.join(" ")}
                strokeLinecap="round"
              />
            </svg>
            <span>
              {LINE_KINDS[k].label} <span className="tiny muted">({lines.filter((l) => l.kind === k).length})</span>
            </span>
          </li>
        ))}
      </ul>

      {network === "water" && <RigoleChecks view={view} />}
      {lines.length > 0 && (
        <details>
          <summary className="tiny">Lignes tracées ({lines.length})</summary>
          <ul className="list" style={{ gap: 4, marginTop: 6 }}>
            {lines.map((l, i) => (
              <li key={l.id} className="row">
                <span className="tiny">
                  {l.name ?? `${LINE_KINDS[l.kind].label} ${i + 1}`} <span className="muted">· {Math.round(lineLength(l.points))} m</span>
                </span>
                <button
                  type="button"
                  className="plan-x"
                  aria-label={`Effacer la ligne ${l.name ?? `${LINE_KINDS[l.kind].label} ${i + 1}`}`}
                  disabled={busy}
                  onClick={() => run(() => api(`/api/homestead/plan/lignes/${l.id}`, { method: "DELETE" }))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {network === "heat" && <HeatComparisonPanel view={view} run={run} busy={busy} />}
    </aside>
  );
}

/** « +16 −4,2 kWh », ou un tiret quand rien n'est estimé. */
function signed(produce: number, consume: number, unit: string): string {
  const parts = [produce > 0 ? `+${produce.toLocaleString("fr-BE")}` : "", consume > 0 ? `−${consume.toLocaleString("fr-BE")}` : ""].filter(
    Boolean,
  );
  return parts.length ? `${parts.join(" ")} ${unit}` : "—";
}

function lineLength(points: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  return total;
}

function RigoleChecks({ view }: { view: PlanView }) {
  const rigoles = view.lines.filter((l) => l.kind === "rigole");
  if (!rigoles.length) return null;
  return (
    <>
      <h3 className="plan-side-sub">Pente des rigoles</h3>
      <ul className="list" style={{ gap: 4 }}>
        {rigoles.map((r, i) => {
          const slope = rigoleSlope(r.points, view.relief, view.terrain.reliefStep);
          const name = r.name ?? `Rigole ${i + 1}`;
          return (
            <li key={r.id} className="tiny">
              {slope.uphill.length ? (
                <span className="warn">
                  {name} : l&apos;eau remonte sur {slope.uphill.length} tronçon{slope.uphill.length > 1 ? "s" : ""} (jusqu&apos;à{" "}
                  {Math.max(...slope.uphill.map((u) => u.riseCm))} cm). Creuse le relief ou inverse le sens.
                </span>
              ) : (
                <span>
                  {name} : descend de {slope.drop.toLocaleString("fr-BE", { maximumFractionDigits: 2 })} m sur {Math.round(slope.length)} m
                  ({slope.slopePct.toLocaleString("fr-BE", { maximumFractionDigits: 1 })} %)
                  {slope.slopePct < 0.5 && " — très plat, l'eau risque de stagner"}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function HeatComparisonPanel({ view, run, busy }: { view: PlanView; run: Run; busy: boolean }) {
  const { heat } = view;
  return (
    <>
      <h3 className="plan-side-sub">Comparer les chauffages</h3>
      <p className="tiny muted">
        Besoin : {heat.needKwh.toLocaleString("fr-BE")} kWh par an
        {heat.estimated ? ` (estimé pour ${heat.heatedM2} m² chauffés, maison bien isolée)` : ""}.
      </p>
      {heat.comparison.length === 0 ? (
        <p className="tiny muted">Ajoute deux ou trois options pour les comparer sur dix ans.</p>
      ) : (
        <div className="table-wrap">
          <table className="table plan-heat">
            <caption className="sr">Coût de chaque chauffage sur dix ans</caption>
            <thead>
              <tr>
                <th scope="col">Option</th>
                <th scope="col">Par an</th>
                <th scope="col">Sur 10 ans</th>
                <th scope="col">
                  <span className="sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {heat.comparison.map((c, i) => {
                const option = heat.options.find((o) => o.id === c.id)!;
                return (
                  <tr key={c.id}>
                    <th scope="row">
                      {c.name}
                      {option.chosen && <span className="tiny"> · choisi</span>}
                      {i === 0 && heat.comparison.length > 1 && <span className="tiny success"> · le moins cher</span>}
                    </th>
                    <td className="mono">{formatCents(c.yearlyCents)}</td>
                    <td className="mono">{formatCents(c.tenYearCents)}</td>
                    <td>
                      <span className="cluster" style={{ gap: 4, flexWrap: "nowrap" }}>
                        {!option.chosen && (
                          <button
                            type="button"
                            className="btn small"
                            disabled={busy}
                            aria-label={`Choisir ${c.name}`}
                            onClick={() =>
                              run(() => api(`/api/homestead/plan/chauffage/${c.id}`, { method: "PATCH", body: { chosen: true } }))
                            }
                          >
                            Choisir
                          </button>
                        )}
                        <button
                          type="button"
                          className="plan-x"
                          aria-label={`Enlever ${c.name}`}
                          disabled={busy}
                          onClick={() => run(() => api(`/api/homestead/plan/chauffage/${c.id}`, { method: "DELETE" }))}
                        >
                          ×
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <details>
        <summary className="tiny">Ajouter une option</summary>
        <form
          className="stack"
          style={{ gap: 6, marginTop: 6 }}
          onSubmit={submitHandler(async (data, form) => {
            const kind = String(data.get("kind")) as (typeof HEAT_KIND_IDS)[number];
            const install = Number(String(data.get("install") ?? "0").replace(",", ".")) || 0;
            const ok = await run(() =>
              api("/api/homestead/plan/chauffage", {
                body: {
                  kind,
                  name: String(data.get("name") || HEAT_KINDS[kind].label),
                  install,
                  freeShare: Number(data.get("freeShare") || 0),
                },
              }),
            );
            if (ok) form.reset();
          })}
        >
          <label className="field">
            <span>Sorte</span>
            <select className="select" name="kind" defaultValue="heat_pump">
              {HEAT_KIND_IDS.map((k) => (
                <option key={k} value={k}>
                  {HEAT_KINDS[k].label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Nom (facultatif)</span>
            <input className="input" name="name" maxLength={120} />
          </label>
          <div className="form-grid">
            <label className="field">
              <span>Installation (€)</span>
              <input className="input" name="install" inputMode="decimal" defaultValue="0" />
            </label>
            <label className="field">
              <span>Part gratuite (%)</span>
              <input className="input" name="freeShare" inputMode="numeric" defaultValue="0" />
            </label>
          </div>
          <p className="tiny muted">Part gratuite : bois du terrain, soleil… Rendement et prix de l&apos;énergie se règlent ensuite.</p>
          <button type="submit" className="btn small" disabled={busy}>
            Ajouter
          </button>
        </form>
      </details>
    </>
  );
}
