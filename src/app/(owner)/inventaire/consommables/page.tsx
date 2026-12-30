import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { ConsumableAddButton, ConsumableEditButton, ConsumableMoves } from "@/components/inventory/consumables";
import { RemoveButton } from "@/components/inventory/forms";
import { LodgingSelect } from "@/components/inventory/lodging-controls";
import { listLodgings } from "@/domains/inventory/lodgings";
import { consumableCount, listConsumables, type Consumable } from "@/domains/inventory/consumables";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Consommables" };
export const dynamic = "force-dynamic";

/**
 * Consommables (30/12/2026, demande d'Alex) : ce qu'on rachète quand il n'en reste presque plus. « J'en entame un »
 * retire 1 ; sous le seuil de l'article, SYLAS prévient une fois, et l'article remonte en tête sous « À racheter ».
 */
export default async function ConsumablesPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [consumables, lodgings] = await Promise.all([listConsumables(pool), listLodgings(pool)]);
  const low = consumables.filter((c) => c.low);
  const fine = consumables.filter((c) => !c.low);

  const line = (c: Consumable) => (
    <li key={c.id} className="find-card">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <p className="find-title">
          <Link href={`/inventaire/consommables/${c.id}`}>{c.name}</Link>
        </p>
        <b className="mono">{consumableCount(c.quantity, c.unit)}</b>
      </div>
      <p className="tiny muted" style={{ margin: 0 }}>
        {c.alertAt === null ? "Pas d'alerte" : `Alerte à ${c.alertAt} ou moins`}
        {c.place ? ` · ${c.place}` : ""}
      </p>
      {c.notes && <p className="find-notes tiny">{c.notes}</p>}
      <div className="cluster">
        <ConsumableMoves id={c.id} name={c.name} quantity={c.quantity} />
        <ConsumableEditButton
          consumable={{ id: c.id, name: c.name, quantity: c.quantity, alertAt: c.alertAt, unit: c.unit, place: c.place, notes: c.notes }}
        />
        <LodgingSelect itemId={c.id} name={c.name} value={c.lodging} lodgings={lodgings} />
        <RemoveButton
          path={`/api/inventaire/consommables/${c.id}`}
          label="Ne plus suivre"
          confirm={`Ne plus suivre « ${c.name} » ? Son stock ne sera plus compté.`}
        />
      </div>
    </li>
  );

  return (
    <div className="stack">
      <div className="cluster" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h1 className="page-title">Consommables</h1>
          <p className="page-intro">
            Ce que tu rachètes quand il n&apos;en reste presque plus : brosses à dents, flacons, piles. Pas le frigo. Quand tu entames une
            unité, un clic ; sous le seuil, SYLAS te prévient.
          </p>
        </div>
        <div className="cluster">
          <Link className="btn" href="/inventaire/consommables/etiquettes">
            QR codes à coller
          </Link>
          <ConsumableAddButton />
        </div>
      </div>
      {consumables.length === 0 ? (
        <Panel id="consommables" title="Suivis" span={12}>
          <Empty>Rien de suivi pour l&apos;instant : ajoute le premier avec « + ».</Empty>
        </Panel>
      ) : (
        <>
          {low.length > 0 && (
            <Panel id="a-racheter" title="À racheter" aside={<b>{low.length}</b>} span={12}>
              <ul className="find-grid" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {low.map(line)}
              </ul>
            </Panel>
          )}
          <Panel id="en-stock" title="En stock" aside={<b>{fine.length}</b>} span={12}>
            {fine.length === 0 ? (
              <Empty>Tout ce qui est suivi est à racheter.</Empty>
            ) : (
              <ul className="find-grid" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {fine.map(line)}
              </ul>
            )}
          </Panel>
        </>
      )}
      <p className="tiny muted">
        Les médicaments d&apos;un traitement gardent leur stock dans <Link href="/sante/dossier">Santé › Dossier</Link> : il n&apos;est pas
        compté ici une seconde fois.
      </p>
    </div>
  );
}
