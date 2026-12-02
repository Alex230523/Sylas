import { ShoppingList } from "@/components/health/shopping-list";
import { listShopping } from "@/domains/health/shopping";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Liste de courses" };

/**
 * Liste de courses (dans SYLAS seulement). SYLAS y ajoute un complément non
 * discret dont le stock est bas ; le reste, c'est toi.
 */
export default async function ShoppingPage() {
  await requireOwnerPage();
  const items = await listShopping(getPool());
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Liste de courses</h1>
        <p className="page-intro">À transmettre à la maison comme tu veux : SYLAS n&apos;envoie rien.</p>
      </div>
      <section className="panel" aria-labelledby="courses">
        <h2 id="courses" className="lbl">
          <span>◢ À acheter</span>
          <span>{items.filter((i) => !i.done).length}</span>
        </h2>
        <ShoppingList items={items.map((i) => ({ id: i.id, label: i.label, quantity: i.quantity, addedBy: i.addedBy, done: i.done }))} />
      </section>
    </div>
  );
}
