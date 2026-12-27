import Link from "@/components/link";
import { formatCents } from "@/domains/finances/format";
import { Empty } from "@/components/hud";
import { WishButton } from "@/components/spaces/wish-button";
import { listSharedWishes } from "@/domains/inventory/shared-wishlist";
import { allowsSpace } from "@/lib/spaces";
import { withMemberScope } from "@/lib/db/member-scope";
import { getPool } from "@/server/runtime";
import { requireMemberSpace } from "@/server/session";

export const metadata = { title: "Wishlist" };

/**
 * Espace « Wishlist » d'un proche : les envies d'Alex qu'il n'a pas encore,
 * les plus fortes d'abord. En écriture, « Je l'offre » marque une envie déjà
 * prise : les autres proches le voient (pour ne pas offrir deux fois la même
 * chose), Alex jamais.
 */
export default async function SharedWishlistPage() {
  const { session, grants } = await requireMemberSpace("wishlist");
  const wishes = await withMemberScope(getPool(), session.userId, (db) => listSharedWishes(db));
  const canTake = allowsSpace(grants, "wishlist", "write");
  const free = wishes.filter((w) => !w.taken).length;

  return (
    <div className="stack">
      <div>
        <p className="tiny">
          <Link href="/proches">← Mes espaces</Link>
        </p>
        <h1 className="page-title">Wishlist d&apos;Alex</h1>
        <p className="page-intro">
          Ce qui ferait plaisir à Alex.
          {canTake ? " Tu offres quelque chose ? Dis-le ici : les autres proches le verront, Alex ne le saura pas." : ""}
        </p>
      </div>
      <section className="panel" aria-labelledby="envies">
        <h2 id="envies" className="lbl">
          <span>Envies</span>
          <b>{free} encore libres</b>
        </h2>
        {wishes.length === 0 ? (
          <Empty>La wishlist est vide pour l&apos;instant.</Empty>
        ) : (
          <ul className="list wish-list">
            {wishes.map((w) => (
              <li key={w.id} className="wish" data-taken={w.taken || undefined}>
                <div className="stack" style={{ gap: 4 }}>
                  <strong>{w.name}</strong>
                  <span className="tiny soft">
                    {[w.priorityLabel, w.category, w.priceCents !== null ? `environ ${formatCents(w.priceCents)}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  {w.notes && <span className="tiny">{w.notes}</span>}
                  {w.url && (
                    <a className="tiny" href={w.url} target="_blank" rel="noopener noreferrer">
                      Voir le lien<span className="sr"> pour {w.name}</span>
                    </a>
                  )}
                </div>
                <div className="wish-state">
                  {w.taken && !w.takenByMe ? (
                    <span className="chip">Déjà pris{w.takenBy ? ` par ${w.takenBy}` : ""}</span>
                  ) : canTake ? (
                    <WishButton wishId={w.id} name={w.name} takenByMe={w.takenByMe} />
                  ) : w.takenByMe ? (
                    <span className="chip">Tu l&apos;offres</span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
