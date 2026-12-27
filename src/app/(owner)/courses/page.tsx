import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { CopyShopping, FrequentShopping, ShoppingList } from "@/components/health/shopping-list";
import { nextOccurrenceTitled } from "@/domains/calendar/events";
import { listFrequentShopping, listShopping } from "@/domains/health/shopping";
import { alreadyInGarden, shoppingText } from "@/domains/health/shopping-aisles";
import { gardenWork } from "@/domains/homestead/format";
import { listPlants } from "@/domains/homestead/plants";
import { addDays, localDate, localTime, startOfLocalDay } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Liste de courses" };

const MONTH = new Intl.DateTimeFormat("fr-BE", { month: "long", timeZone: "UTC" });

/**
 * Liste de courses (dans SYLAS seulement), rangée par rayon. SYLAS y ajoute un complément non
 * discret dont le stock est bas ; le reste, c'est toi. `?magasin=1` : la même liste en grand, à
 * cocher d'un doigt dans le magasin. À côté : la prochaine date de courses de l'agenda, ce que le
 * potager donne ce mois-ci, et la liste à copier.
 */
export default async function ShoppingPage({ searchParams }: { searchParams: Promise<{ magasin?: string }> }) {
  await requireOwnerPage();
  const store = (await searchParams).magasin === "1";
  const pool = getPool();
  const today = localDate();
  const [items, frequent, plants, nextTrip] = await Promise.all([
    listShopping(pool),
    store ? [] : listFrequentShopping(pool),
    store ? [] : listPlants(pool),
    store ? null : nextOccurrenceTitled(pool, "courses", startOfLocalDay(today), startOfLocalDay(addDays(today, 30))),
  ]);
  const open = items.filter((i) => !i.done);
  const harvest = gardenWork(plants, Number(today.slice(5, 7))).harvest.map((p) => p.name);
  const fromGarden = alreadyInGarden(
    harvest,
    open.map((i) => i.label),
  );
  const list = (
    <>
      <section className="panel" aria-labelledby="courses">
        <h2 id="courses" className="lbl">
          <span>À acheter</span>
          <span>{open.length}</span>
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
    </>
  );
  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Liste de courses</h1>
          <p className="page-intro" style={{ marginBottom: 0 }}>
            {open.length === 0
              ? "Rien à acheter"
              : `${open.length} article${open.length > 1 ? "s" : ""} à acheter, rangé${open.length > 1 ? "s" : ""} par rayon`}
            . À transmettre à la maison comme tu veux : SYLAS n&apos;envoie rien.
          </p>
        </div>
        {store ? (
          <Link className="btn" href="/courses">
            Quitter le mode magasin
          </Link>
        ) : (
          open.length > 0 && (
            <Link className="btn primary" href="/courses?magasin=1">
              Mode magasin
            </Link>
          )
        )}
      </div>
      {store ? (
        list
      ) : (
        <div className="tasks-layout">
          <div className="stack tasks-main">{list}</div>
          <aside className="tasks-side" aria-label="Autour des courses">
            <section className="panel" aria-labelledby="prochaines">
              <h2 id="prochaines" className="lbl">
                <span>Prochaines courses</span>
              </h2>
              {nextTrip ? (
                <ul className="side-rows">
                  <li>
                    <Link
                      href={`/agenda/evenements/${nextTrip.eventId}${nextTrip.recurring ? `?occurrence=${nextTrip.start.toISOString()}` : ""}`}
                    >
                      {nextTrip.title}
                    </Link>
                    <span className="muted">
                      {formatDay(localDate(nextTrip.start))}
                      {!nextTrip.allDay && ` à ${localTime(nextTrip.start)}`}
                      {nextTrip.recurring && " · revient dans l'agenda"}
                    </span>
                  </li>
                </ul>
              ) : (
                <p className="tiny muted" style={{ margin: 0 }}>
                  Aucun rendez-vous dont le titre contient « courses » dans les 30 prochains jours.{" "}
                  <Link href="/agenda">Ouvrir l&apos;agenda</Link>
                </p>
              )}
            </section>
            <section className="panel" aria-labelledby="potager">
              <h2 id="potager" className="lbl">
                <span>Du potager en {MONTH.format(new Date(`${today}T12:00:00Z`))}</span>
              </h2>
              {harvest.length > 0 ? (
                <>
                  <p style={{ margin: 0 }}>{harvest.join(", ")}</p>
                  <p className="tiny muted" style={{ marginBottom: 0 }}>
                    {fromGarden.length > 0
                      ? `Aussi sur ta liste : ${fromGarden.join(", ")}. À retirer si le jardin suffit.`
                      : "À récolter ce mois-ci, d'après les plantes du Homestead : inutile de les acheter."}
                  </p>
                </>
              ) : (
                <p className="tiny muted" style={{ margin: 0 }}>
                  Rien à récolter ce mois-ci d&apos;après les <Link href="/homestead">plantes du Homestead</Link>.
                </p>
              )}
            </section>
            <section className="panel" aria-labelledby="partage">
              <h2 id="partage" className="lbl">
                <span>Partage</span>
              </h2>
              <p className="tiny muted" style={{ marginTop: 0 }}>
                SYLAS n&apos;envoie la liste à personne. Copie-la pour la coller dans un message ou une note.
              </p>
              {open.length > 0 ? (
                <CopyShopping text={shoppingText(open)} />
              ) : (
                <p className="tiny muted" style={{ margin: 0 }}>
                  Rien à copier : la liste est vide.
                </p>
              )}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
