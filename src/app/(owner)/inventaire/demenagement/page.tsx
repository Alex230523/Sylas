import Link from "next/link";
import { Empty, Panel } from "@/components/hud";
import { PrintButton } from "@/components/inventory/print-button";
import { InventoryTabs } from "@/components/notes/tabs";
import { movingPlanView } from "@/domains/inventory/library";
import { CARTON_CAPACITY_MM, CARTON_MAX_SIDE_CM } from "@/domains/inventory/moving-format";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Déménagement" };
export const dynamic = "force-dynamic";

/**
 * Plan de déménagement (lot 12B, ADR 0040) : de « Chez moi » au Homestead,
 * carton par carton. Chaque carton va d'un meuble d'aujourd'hui à un meuble du
 * Homestead, ses livres et objets dans l'ordre où ils se reposent. Les
 * étiquettes s'impriment telles quelles.
 */
export default async function MovingPage() {
  await requireOwnerPage();
  const plan = await movingPlanView(getPool());
  const destinations = [...new Set(plan.cartons.map((c) => c.to))];

  return (
    <div className="stack">
      <div className="no-print">
        <h1 className="page-title">Déménagement</h1>
        <p className="page-intro">
          De chez toi au Homestead, carton par carton : chaque carton part d&apos;un meuble et arrive devant un autre, son contenu dans
          l&apos;ordre où il se range. Les places viennent de la <Link href="/inventaire/bibliotheque">bibliothèque</Link> des deux maisons.
        </p>
      </div>
      <div className="no-print">
        <InventoryTabs current="/inventaire/demenagement" />
      </div>

      <div className="g no-print">
        <Panel id="cartons-total" title="Cartons" aside={<b>{plan.totals.cartons}</b>} span={3}>
          <p className="tiny muted">
            dont {plan.totals.fragile} fragile{plan.totals.fragile > 1 ? "s" : ""} (un objet chacun).
          </p>
        </Panel>
        <Panel id="contenu" title="Contenu" span={3}>
          <p className="tiny muted">
            {plan.totals.books} livre{plan.totals.books > 1 ? "s" : ""}, {plan.totals.objects} objet{plan.totals.objects > 1 ? "s" : ""}
          </p>
        </Panel>
        <Panel id="meubles-total" title="Meubles" aside={<b>{plan.furniture.length}</b>} span={3}>
          <p className="tiny muted">qui sont des objets de l&apos;inventaire.</p>
        </Panel>
        <Panel id="sans-place-total" title="Sans place prévue" aside={<b>{plan.noDestination.length}</b>} span={3}>
          <p className="tiny muted">rangés chez toi, rien de prévu au Homestead.</p>
        </Panel>
      </div>

      {plan.cartons.length === 0 && plan.loose.length === 0 ? (
        <Panel id="vide" title="Rien à emballer pour l'instant" span={12}>
          <Empty>
            Le plan se remplit quand un livre ou un objet a sa place prévue au Homestead :{" "}
            <Link href="/inventaire/bibliotheque?maison=homestead">pré-trie la bibliothèque du Homestead</Link>, ou range un objet depuis sa
            fiche.
          </Empty>
        </Panel>
      ) : (
        <>
          <div className="cluster no-print">
            <PrintButton />
            <span className="tiny muted">
              Un carton « livres » reçoit environ {CARTON_CAPACITY_MM / 10} cm de dos ; un objet de plus de {CARTON_MAX_SIDE_CM} cm voyage
              tel quel.
            </span>
          </div>
          {destinations.map((to) => (
            <section key={to} className="stack" aria-label={`Vers ${to}`}>
              <h2 className="plan-side-title no-print">Vers {to}</h2>
              <div className="carton-grid">
                {plan.cartons
                  .filter((c) => c.to === to)
                  .map((c) => (
                    <article key={c.number} className="carton" aria-label={`Carton ${c.number}`} data-fragile={c.fragile || undefined}>
                      <header className="carton-head">
                        <span className="carton-number">Carton {c.number}</span>
                        {c.fragile && <span className="carton-fragile">Fragile</span>}
                      </header>
                      <p className="carton-route">
                        <span>De : {c.from}</span>
                        <span>
                          Vers : <b>{c.to}</b>
                        </span>
                      </p>
                      <ol className="carton-items">
                        {c.items.map((i) => (
                          <li key={i.id}>
                            {i.title} <span className="tiny muted">· {i.place}</span>
                          </li>
                        ))}
                      </ol>
                    </article>
                  ))}
              </div>
            </section>
          ))}
        </>
      )}

      {plan.loose.length > 0 && (
        <Panel id="a-part" title="Voyagent tels quels" aside={<b>{plan.loose.length}</b>} span={12}>
          <ul className="list inline-links" style={{ gap: 6 }}>
            {plan.loose.map((l) => (
              <li key={l.id}>
                <Link href={`/inventaire/objets/${l.id}`}>{l.title}</Link>
                <span className="tiny muted">
                  {" "}
                  · {l.from} → {l.to} ({l.place})
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {plan.furniture.length > 0 && (
        <Panel id="meubles" title="Meubles qui déménagent" aside={<b>{plan.furniture.length}</b>} span={12}>
          <ul className="list inline-links" style={{ gap: 6 }}>
            {plan.furniture.map((f) => (
              <li key={f.objectId}>
                <Link href={`/inventaire/objets/${f.objectId}`}>{f.name}</Link>
                <span className="tiny muted">
                  {" "}
                  · {f.from ?? "pas encore posé chez toi"} → {f.to ?? "pas encore de place au Homestead"}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {plan.noDestination.length > 0 && (
        <Panel id="sans-place" title="Sans place prévue au Homestead" aside={<b>{plan.noDestination.length}</b>} span={12}>
          <p className="tiny muted">
            À ranger dans la <Link href="/inventaire/bibliotheque?maison=homestead">bibliothèque du Homestead</Link>, à vendre ou à donner.
          </p>
          <ul className="list inline-links" style={{ gap: 4 }}>
            {plan.noDestination.slice(0, 200).map((n) => (
              <li key={n.id}>
                <Link href={n.kind === "book" ? `/inventaire/livres/${n.id}` : `/inventaire/objets/${n.id}`}>{n.title}</Link>
                <span className="tiny muted"> · {n.from}</span>
              </li>
            ))}
            {plan.noDestination.length > 200 && <li className="tiny muted">Et {plan.noDestination.length - 200} autre(s).</li>}
          </ul>
        </Panel>
      )}
    </div>
  );
}
