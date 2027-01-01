import Link from "@/components/link";
import { AddMenu } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { spaceChoices, elementStatuses } from "@/components/homestead/choices";
import { ElementForm, SpaceForm } from "@/components/homestead/forms";
import { QuickAddFind } from "@/components/homestead/finds";
import { findCounts } from "@/domains/homestead/finds";
import { formatCents } from "@/domains/finances/format";
import { ELEMENT_STATUSES, label, PRIORITIES, SPACE_STATUSES, ZONES } from "@/domains/homestead/format";
import { listElements, listSpaces, overview } from "@/domains/homestead/spaces";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { PlanPreview } from "@/components/homestead/plan-preview";
import { getTerrain, listParts } from "@/domains/homestead/plan";
import { listLines } from "@/domains/homestead/plan-networks";
import { planPreview } from "@/domains/homestead/plan-preview";

export const metadata = { title: "Homestead" };

/**
 * Homestead (lot 7, ADR 0033) : les espaces du projet d'autonomie par phase,
 * les zones et systèmes (eau, énergie, nourriture, déchets…) avec leur budget
 * et ce qui est déjà dépensé, et les éléments à prévoir.
 */
/** Dépensé sur prévu, en barre : le texte dit la même chose (lecteurs d'écran, impression). */
function Progress({ done, total }: { done: number; total: number }) {
  if (total <= 0) return <span className="tiny muted">pas de budget</span>;
  const pct = Math.round((100 * done) / total);
  return (
    <span className="progress" data-over={pct > 100 || undefined}>
      <span className="progress-bar" aria-hidden="true">
        <span style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
      <span className="mono tiny">{pct} %</span>
    </span>
  );
}

export default async function HomesteadPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [spaces, elements, finds, terrain, parts, lines] = await Promise.all([
    listSpaces(pool),
    listElements(pool),
    findCounts(pool),
    getTerrain(pool),
    listParts(pool),
    listLines(pool),
  ]);
  const preview = planPreview({ terrain, parts, lines });
  const { byZone, totals } = overview(spaces);
  const phases = [...new Set(spaces.map((s) => s.phase))].sort((a, b) => a - b);
  const spaceOptions = spaces.map((s) => ({ id: s.id, label: s.name }));
  const spaceName = new Map(spaces.map((s) => [s.id, s.name]));

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Homestead</h1>
          <p className="page-intro">Le projet d&apos;autonomie : chaque espace, ses systèmes, sa phase et son budget.</p>
        </div>
        <AddMenu
          entries={[
            {
              id: "nouvel-espace",
              label: "Un espace",
              title: "Ajouter un espace",
              wide: true,
              content: <SpaceForm choices={spaceChoices} />,
            },
            {
              id: "nouvel-element",
              label: "Un élément à prévoir",
              title: "Ajouter un élément",
              wide: true,
              content: <ElementForm spaces={spaceOptions} statuses={elementStatuses} />,
            },
          ]}
        />
      </div>
      <QuickAddFind />
      <p className="tiny">
        <Link href="/homestead/trouvailles">
          {finds.total} trouvaille{finds.total > 1 ? "s" : ""} rangée{finds.total > 1 ? "s" : ""}
          {finds.inbox ? ` · ${finds.inbox} à trier` : ""}
        </Link>
      </p>
      <div className="g">
        <Panel id="chiffres" title="En chiffres" span={4}>
          <ul className="list" style={{ gap: 6 }}>
            <li className="row">
              <span>Espaces</span>
              <span className="mono">
                {totals.done} / {totals.spaces} faits
              </span>
            </li>
            <li className="row">
              <span>Budget prévu</span>
              <span className="mono">{formatCents(totals.budgetCents)}</span>
            </li>
            <li className="row">
              <span>Coût des éléments</span>
              <span className="mono">{formatCents(totals.elementsCostCents)}</span>
            </li>
            <li className="row">
              <span>Déjà dépensé</span>
              <span className="mono">{formatCents(totals.spentCents)}</span>
            </li>
          </ul>
        </Panel>
        <Panel id="zones" title="Zones et systèmes" span={8}>
          {byZone.length === 0 ? (
            <Empty>Aucun espace rattaché à une zone pour l&apos;instant.</Empty>
          ) : (
            <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Zones et systèmes">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Zone</th>
                    <th scope="col">Espaces</th>
                    <th scope="col">Faits</th>
                    <th scope="col">Budget</th>
                    <th scope="col">Dépensé</th>
                    <th scope="col">Avancement du budget</th>
                  </tr>
                </thead>
                <tbody>
                  {byZone.map((z) => (
                    <tr key={z.zone}>
                      <th scope="row">
                        {ZONES[z.zone].label}
                        {ZONES[z.zone].system && <span className="mono tiny muted"> · système</span>}
                      </th>
                      <td className="mono">{z.spaces}</td>
                      <td className="mono">{z.done}</td>
                      <td className="mono">{formatCents(z.budgetCents)}</td>
                      <td className="mono">{formatCents(z.spentCents)}</td>
                      <td>
                        <Progress done={z.spentCents} total={z.budgetCents} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel id="plan" title="Plan 3D" aside={<Link href="/homestead/plan">Ouvrir le plan</Link>} span={12}>
          {preview.parts.length === 0 ? (
            <Empty>
              Rien n&apos;est encore posé sur le terrain. <Link href="/homestead/plan">Dessiner le plan</Link> : la maison, les bacs, les
              cuves, puis les réseaux.
            </Empty>
          ) : (
            <PlanPreview preview={preview} />
          )}
        </Panel>
        <Panel id="espaces" title="Espaces par phase" aside={<b>{spaces.length}</b>} span={12}>
          {spaces.length === 0 ? (
            <Empty>Ajoute le premier espace (poulailler, potager, atelier…), ou importe la base « Rooms » de Notion.</Empty>
          ) : (
            <div className="stack">
              {phases.map((phase) => (
                <section key={phase} className="stack" style={{ gap: 6 }} aria-label={`Phase ${phase}`}>
                  <h2 className="mono tiny muted">Phase {phase}</h2>
                  <ul className="list" style={{ gap: 8 }}>
                    {spaces
                      .filter((s) => s.phase === phase)
                      .map((s) => (
                        <li key={s.id} className="row">
                          <span>
                            <Link href={`/homestead/espaces/${s.id}`}>{s.name}</Link>
                            <span className="tiny muted"> · {s.zones.map((z) => ZONES[z].label).join(", ") || "sans zone"}</span>
                          </span>
                          <span className="mono tiny">
                            {label(SPACE_STATUSES, s.status)} · {label(PRIORITIES, s.priority)}
                            {s.budgetCents !== null ? ` · ${formatCents(s.budgetCents)}` : ""}
                          </span>
                        </li>
                      ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </Panel>
        <Panel id="elements" title="Éléments à prévoir" aside={<b>{elements.length}</b>} span={12}>
          {elements.length === 0 ? (
            <Empty>Aucun élément : une citerne, des panneaux, un composteur…</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {elements.map((e) => (
                <li key={e.id} className="row">
                  <span>
                    {e.url ? (
                      <a href={e.url} rel="noreferrer noopener" target="_blank">
                        {e.name}
                      </a>
                    ) : (
                      e.name
                    )}
                    <span className="tiny muted">
                      {" "}
                      ·{" "}
                      {e.spaceIds
                        .map((id) => spaceName.get(id))
                        .filter(Boolean)
                        .join(", ") || "aucun espace"}
                    </span>
                  </span>
                  <span className="mono tiny">
                    {label(ELEMENT_STATUSES, e.status)}
                    {e.costCents !== null ? ` · ${formatCents(e.costCents)}` : ""}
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
