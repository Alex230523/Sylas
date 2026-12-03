import Link from "next/link";
import { Empty, Panel } from "@/components/hud";
import { formatDay } from "@/components/format";
import { objectCategoryOptions } from "@/components/inventory/choices";
import { ObjectForm } from "@/components/inventory/forms";
import { InventoryTabs } from "@/components/notes/tabs";
import { localDate } from "@/lib/time";
import { formatCents } from "@/domains/finances/format";
import { insuredValue, OBJECT_CATEGORIES, WARRANTY_LABELS, warrantyState } from "@/domains/inventory/format";
import { listObjects, objectPlaces } from "@/domains/inventory/objects";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Objets" };

/** Objets et outils (lot 8) : par pièce, filtrés par pièce ou collection, avec leur valeur et leur garantie. */
export default async function ObjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ piece?: string; collection?: string; q?: string }>;
}) {
  await requireOwnerPage();
  const search = await searchParams;
  const pool = getPool();
  const filter = {
    room: search.piece?.trim().slice(0, 100) || undefined,
    collection: search.collection?.trim().slice(0, 100) || undefined,
    q: search.q?.trim().slice(0, 200) || undefined,
  };
  const [objects, places] = await Promise.all([listObjects(pool, filter), objectPlaces(pool)]);
  const today = localDate();
  const byRoom = new Map<string, typeof objects>();
  for (const o of objects) {
    const room = o.room ?? "Sans pièce";
    byRoom.set(room, [...(byRoom.get(room) ?? []), o]);
  }

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Objets</h1>
        <p className="page-intro">Ce que tu possèdes, où c&apos;est, ce que ça vaut et jusqu&apos;à quand c&apos;est garanti.</p>
      </div>
      <InventoryTabs current="/inventaire/objets" />
      <div className="g">
        <Panel
          id="liste"
          title={filter.collection ? `Collection « ${filter.collection} »` : filter.room ? filter.room : "Tous les objets"}
          aside={<b>{objects.length}</b>}
          span={8}
        >
          <form className="cluster" role="search" action="/inventaire/objets">
            <label className="field" style={{ flex: "1 1 200px" }}>
              <span>Chercher (nom, marque, modèle)</span>
              <input className="input" name="q" type="search" defaultValue={filter.q ?? ""} maxLength={200} />
            </label>
            {places.rooms.length > 0 && (
              <label className="field">
                <span>Pièce</span>
                <select className="select" name="piece" defaultValue={filter.room ?? ""}>
                  <option value="">Toutes</option>
                  {places.rooms.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {places.collections.length > 0 && (
              <label className="field">
                <span>Collection</span>
                <select className="select" name="collection" defaultValue={filter.collection ?? ""}>
                  <option value="">Toutes</option>
                  {places.collections.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="submit" className="btn">
              Filtrer
            </button>
          </form>
          {objects.length === 0 ? (
            <Empty>
              {filter.q || filter.room || filter.collection
                ? "Aucun objet ne correspond."
                : "Pas encore d'objet : commence par ceux qui ont de la valeur."}
            </Empty>
          ) : (
            [...byRoom.entries()].map(([room, list]) => (
              <section key={room} aria-label={room} className="stack" style={{ gap: 6, marginTop: 12 }}>
                <h3 className="mono tiny muted">{room.toUpperCase()}</h3>
                <ul className="list" style={{ gap: 8 }}>
                  {list.map((o) => {
                    const warranty = warrantyState(o.warrantyUntil, today);
                    return (
                      <li key={o.id} className="row">
                        <span className="stack" style={{ gap: 2 }}>
                          <Link href={`/inventaire/objets/${o.id}`}>{o.name}</Link>
                          <span className="tiny soft">
                            {OBJECT_CATEGORIES[o.category]}
                            {o.collection ? ` · ${o.collection}` : ""}
                            {o.quantity > 1 ? ` · ×${o.quantity}` : ""}
                            {o.loanedTo ? ` · prêté à ${o.loanedTo}` : ""}
                          </span>
                        </span>
                        <span className="mono tiny" data-tone={warranty === "ending" ? "warning" : undefined}>
                          {o.valueCents !== null || o.priceCents !== null ? formatCents(insuredValue(o)) : "—"}
                          {warranty === "active" || warranty === "ending"
                            ? ` · ${WARRANTY_LABELS[warranty].toUpperCase()} ${formatDay(o.warrantyUntil!).toUpperCase()}`
                            : ""}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </Panel>
        <Panel id="ajouter" title="Ajouter un objet" span={4}>
          <ObjectForm categories={objectCategoryOptions} rooms={places.rooms} collections={places.collections} />
        </Panel>
      </div>
    </div>
  );
}
