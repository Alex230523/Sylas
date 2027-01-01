import { AddMenu } from "@/components/add-menu";
import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { ObjectTabs } from "@/components/inventory/object-tabs";
import { formatDay } from "@/components/format";
import { CategoryManager } from "@/components/inventory/category-manager";
import { ObjectForm } from "@/components/inventory/forms";
import { localDate } from "@/lib/time";
import { formatCents } from "@/domains/finances/format";
import { categoryGroups, listCategories } from "@/domains/inventory/categories";
import { insuredValue, OBJECT_CATEGORIES, WARRANTY_LABELS, warrantyState } from "@/domains/inventory/format";
import { listObjects, objectPlaces } from "@/domains/inventory/objects";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Inventaire" };

/**
 * Objets et outils (lot 8) : par pièce, filtrés par pièce, collection ou
 * catégorie (deux niveaux, lot 12B), avec leur valeur et leur garantie.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ObjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ piece?: string; collection?: string; q?: string; categorie?: string }>;
}) {
  await requireOwnerPage();
  const search = await searchParams;
  const pool = getPool();
  const filter = {
    room: search.piece?.trim().slice(0, 100) || undefined,
    collection: search.collection?.trim().slice(0, 100) || undefined,
    q: search.q?.trim().slice(0, 200) || undefined,
    categoryId: search.categorie && UUID.test(search.categorie) ? search.categorie : undefined,
  };
  const [objects, places, tree] = await Promise.all([listObjects(pool, filter), objectPlaces(pool), listCategories(pool)]);
  const groups = categoryGroups(tree);
  const categoryName = new Map(
    tree.flatMap((t) => [[t.id, t.name] as const, ...t.children.map((c) => [c.id, `${t.name} › ${c.name}`] as const)]),
  );
  const today = localDate();
  const byRoom = new Map<string, typeof objects>();
  for (const o of objects) {
    const room = o.room ?? "Sans pièce";
    byRoom.set(room, [...(byRoom.get(room) ?? []), o]);
  }

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Inventaire</h1>
          <p className="page-intro">Ce que tu possèdes, où c&apos;est, ce que ça vaut et jusqu&apos;à quand c&apos;est garanti.</p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter",
              label: "Ajouter un objet",
              title: "Ajouter un objet",
              wide: true,
              content: <ObjectForm categories={groups} rooms={places.rooms} collections={places.collections} />,
            },
          ]}
        />
      </div>
      <ObjectTabs current="objets" />
      <div className="g">
        <Panel
          id="liste"
          title={
            filter.categoryId
              ? (categoryName.get(filter.categoryId) ?? "Catégorie")
              : filter.collection
                ? `Collection « ${filter.collection} »`
                : filter.room
                  ? filter.room
                  : "Tous les objets"
          }
          aside={<b>{objects.length}</b>}
          span={12}
        >
          <form className="cluster" role="search" action="/inventaire/objets">
            <label className="field" style={{ flex: "1 1 200px" }}>
              <span>Chercher (nom, marque, modèle)</span>
              <input className="input" name="q" type="search" defaultValue={filter.q ?? ""} maxLength={200} />
            </label>
            <label className="field">
              <span>Catégorie</span>
              <select className="select" name="categorie" defaultValue={filter.categoryId ?? ""}>
                <option value="">Toutes</option>
                {tree.map((t) => (
                  <optgroup key={t.id} label={t.name}>
                    <option value={t.id}>
                      {t.name} (tout, {t.count})
                    </option>
                    {t.children.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.count})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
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
              {filter.q || filter.room || filter.collection || filter.categoryId
                ? "Aucun objet ne correspond."
                : "Pas encore d'objet : commence par ceux qui ont de la valeur."}
            </Empty>
          ) : (
            [...byRoom.entries()].map(([room, list]) => (
              <section key={room} aria-label={room} className="stack" style={{ gap: 6, marginTop: 12 }}>
                <h3 className="mono tiny muted">{room}</h3>
                <ul className="list" style={{ gap: 8 }}>
                  {list.map((o) => {
                    const warranty = warrantyState(o.warrantyUntil, today);
                    return (
                      <li key={o.id} className="row">
                        <span className="stack" style={{ gap: 2 }}>
                          <Link href={`/inventaire/objets/${o.id}`}>{o.name}</Link>
                          <span className="tiny soft">
                            {o.categoryPath ?? OBJECT_CATEGORIES[o.category]}
                            {o.collection ? ` · ${o.collection}` : ""}
                            {o.quantity > 1 ? ` · ×${o.quantity}` : ""}
                            {o.loanedTo ? ` · prêté à ${o.loanedTo}` : ""}
                          </span>
                        </span>
                        <span className="mono tiny" data-tone={warranty === "ending" ? "warning" : undefined}>
                          {o.valueCents !== null || o.priceCents !== null ? formatCents(insuredValue(o)) : "—"}
                          {warranty === "active" || warranty === "ending"
                            ? ` · ${WARRANTY_LABELS[warranty]} ${formatDay(o.warrantyUntil!)}`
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
        <Panel id="categories" title="Catégories" aside={<b>{tree.length}</b>} span={12}>
          <details>
            <summary>Ranger, renommer, ajouter des catégories (deux niveaux : Antiquité › Horlogerie)</summary>
            <div style={{ marginTop: 12 }}>
              <CategoryManager tree={tree} />
            </div>
          </details>
        </Panel>
      </div>
    </div>
  );
}
