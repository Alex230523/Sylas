import Link from "next/link";
import { FrequentShopping, ShoppingList } from "@/components/health/shopping-list";
import { listFrequentShopping, listShopping } from "@/domains/health/shopping";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Liste de courses" };

/**
 * Liste de courses (dans SYLAS seulement), rangée par rayon. SYLAS y ajoute un complément non
 * discret dont le stock est bas ; le reste, c'est toi. `?magasin=1` : la même liste en grand, à
 * cocher d'un doigt dans le magasin.
 */
export default async function ShoppingPage({ searchParams }: { searchParams: Promise<{ magasin?: string }> }) {
  await requireOwnerPage();
  const store = (await searchParams).magasin === "1";
  const pool = getPool();
  const [items, frequent] = await Promise.all([listShopping(pool), store ? [] : listFrequentShopping(pool)]);
  const open = items.filter((i) => !i.done).length;
  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Liste de courses</h1>
          <p className="page-intro" style={{ marginBottom: 0 }}>
            {open === 0 ? "Rien à acheter" : `${open} article${open > 1 ? "s" : ""} à acheter, rangé${open > 1 ? "s" : ""} par rayon`}. À
            transmettre à la maison comme tu veux : SYLAS n&apos;envoie rien.
          </p>
        </div>
        {store ? (
          <Link className="btn" href="/courses">
            Quitter le mode magasin
          </Link>
        ) : (
          open > 0 && (
            <Link className="btn primary" href="/courses?magasin=1">
              Mode magasin
            </Link>
          )
        )}
      </div>
      <section className="panel" aria-labelledby="courses">
        <h2 id="courses" className="lbl">
          <span>À acheter</span>
          <span>{open}</span>
        </h2>
        <ShoppingList
          store={store}
          items={items.map((i) => ({
            id: i.id,
            label: i.label,
            quantity: i.quantity,
            addedBy: i.addedBy,
            done: i.done,
            aisle: i.aisle,
            inBasket: i.inBasket,
          }))}
        />
      </section>
      {frequent.length > 0 && (
        <section className="panel" aria-labelledby="souvent">
          <h2 id="souvent" className="lbl">
            <span>Souvent achetés</span>
          </h2>
          <p className="tiny muted" style={{ marginTop: 0 }}>
            Ce que tu coches le plus souvent, et qui n&apos;est pas déjà sur la liste. Un clic l&apos;y remet.
          </p>
          <FrequentShopping items={frequent.map((f) => ({ label: f.label, aisle: f.aisle }))} />
        </section>
      )}
    </div>
  );
}
