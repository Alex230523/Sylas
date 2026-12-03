import Link from "next/link";
import { Empty, Panel } from "@/components/hud";
import { formatDay } from "@/components/format";
import { objectCategoryOptions, wishPriorityOptions } from "@/components/inventory/choices";
import { RemoveButton, WishForm, WishObtain } from "@/components/inventory/forms";
import { InventoryTabs } from "@/components/notes/tabs";
import { formatCents } from "@/domains/finances/format";
import { WISH_PRIORITIES } from "@/domains/inventory/format";
import { listWishes } from "@/domains/inventory/wishes";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Wishlist" };

/** Wishlist (lot 8) : les envies par priorité ; « Je l'ai » les fait entrer dans l'inventaire. */
export default async function WishlistPage() {
  await requireOwnerPage();
  const wishes = await listWishes(getPool());
  const open = wishes.filter((w) => !w.obtainedOn);
  const obtained = wishes.filter((w) => w.obtainedOn);
  const total = open.reduce((s, w) => s + (w.priceCents ?? 0), 0);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Wishlist</h1>
        <p className="page-intro">Ce qui te fait envie. Quand tu l&apos;as, un clic l&apos;ajoute à l&apos;inventaire avec son prix.</p>
      </div>
      <InventoryTabs current="/inventaire/wishlist" />
      <div className="g">
        <Panel id="envies" title="Envies" aside={<b>{open.length}</b>} span={8}>
          {open.length === 0 ? (
            <Empty>Rien pour l&apos;instant : ajoute une envie, ou importe ta wishlist Notion.</Empty>
          ) : (
            <ul className="list" style={{ gap: 12 }}>
              {open.map((w) => (
                <li key={w.id} className="stack" style={{ gap: 4 }}>
                  <div className="row">
                    <span className="stack" style={{ gap: 2 }}>
                      {w.url ? (
                        <a href={w.url} target="_blank" rel="noreferrer noopener">
                          {w.name}
                        </a>
                      ) : (
                        w.name
                      )}
                      <span className="tiny soft">
                        {WISH_PRIORITIES[w.priority]}
                        {w.category ? ` · ${w.category}` : ""}
                      </span>
                    </span>
                    <span className="mono tiny">{w.priceCents !== null ? formatCents(w.priceCents) : "—"}</span>
                  </div>
                  {w.notes && <p className="tiny soft">{w.notes}</p>}
                  <div className="cluster">
                    <WishObtain id={w.id} name={w.name} categories={objectCategoryOptions} />
                    <RemoveButton
                      path={`/api/inventaire/envies/${w.id}`}
                      label="Retirer"
                      confirm={`Retirer « ${w.name} » de la wishlist ?`}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
          {open.length > 0 && <p className="mono tiny muted">TOTAL DES ENVIES CHIFFRÉES : {formatCents(total)}</p>}
        </Panel>
        <Panel id="ajouter" title="Ajouter une envie" span={4}>
          <WishForm priorities={wishPriorityOptions} />
        </Panel>
        {obtained.length > 0 && (
          <Panel id="obtenues" title="Obtenues" aside={<b>{obtained.length}</b>} span={12}>
            <ul className="list" style={{ gap: 6 }}>
              {obtained.map((w) => (
                <li key={w.id} className="row">
                  <span>{w.objectId ? <Link href={`/inventaire/objets/${w.objectId}`}>{w.name}</Link> : w.name}</span>
                  <span className="mono tiny">{formatDay(w.obtainedOn!).toUpperCase()}</span>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </div>
  );
}
