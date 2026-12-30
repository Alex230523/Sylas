import { formatCents, monthLabel } from "@/domains/finances/format";
import { groceryBudget } from "@/domains/finances/groceries";
import Link from "@/components/link";
import { formatDay } from "@/components/format";
import {
  CopyShopping,
  FinishShopping,
  FrequentShopping,
  ShoppingList,
  ShoppingListSettings,
  ShoppingListTabs,
  type ListTab,
} from "@/components/health/shopping-list";
import { listOccurrences, nextOccurrenceTitled } from "@/domains/calendar/events";
import { listFrequentShopping, listShopping } from "@/domains/health/shopping";
import { alreadyInGarden, shoppingText } from "@/domains/health/shopping-aisles";
import { listShoppingLists, UNFILED, UNFILED_LABEL, type ShoppingListEvent } from "@/domains/health/shopping-lists";
import { gardenWork } from "@/domains/homestead/format";
import { listPlants } from "@/domains/homestead/plants";
import { addDays, localDate, localTime, startOfLocalDay } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Liste de courses" };

const MONTH = new Intl.DateTimeFormat("fr-BE", { month: "long", timeZone: "UTC" });

const when = (event: ShoppingListEvent) =>
  event.start ? `${formatDay(localDate(event.start))}${event.allDay ? "" : ` à ${localTime(event.start)}`}` : "rendez-vous passé";

/**
 * Liste de courses (dans SYLAS seulement). Plusieurs listes, une par magasin (ADR 0080) : « Tout »
 * les montre d'un coup, triées par magasin, par rayon ou dans l'ordre d'ajout ; `?liste=` n'en montre
 * qu'une ; « À ranger » tient ce qui n'a pas de magasin, dont ce que SYLAS ajoute seul (stock bas).
 * `?magasin=1` : la liste choisie en grand, à cocher d'un doigt. Une liste se relie à un rendez-vous
 * de l'agenda. À côté : ce que le potager donne ce mois-ci, et la liste à copier.
 */
export default async function ShoppingPage({
  searchParams,
}: {
  searchParams: Promise<{ magasin?: string; liste?: string; fini?: string }>;
}) {
  await requireOwnerPage();
  const params = await searchParams;
  const finishing = params.fini === "1";
  const store = params.magasin === "1" || finishing;
  const pool = getPool();
  const today = localDate();
  const now = new Date();
  const [budget, allItems, lists, frequent, plants, nextTrip] = await Promise.all([
    // En mode magasin, pas de chiffre de budget à l'écran : rien à lire.
    store ? null : groceryBudget(pool, today),
    listShopping(pool),
    listShoppingLists(pool, now),
    store ? [] : listFrequentShopping(pool),
    store ? [] : listPlants(pool),
    store ? null : nextOccurrenceTitled(pool, "courses", startOfLocalDay(today), startOfLocalDay(addDays(today, 30))),
  ]);
  // La liste montrée : toutes (`undefined`), « à ranger » (`null`) ou une seule ; une adresse inconnue montre tout.
  const pickedList = lists.find((l) => l.id === params.liste) ?? null;
  const picked: string | null | undefined = pickedList ? pickedList.id : params.liste === UNFILED ? null : undefined;
  const known = new Set(lists.map((l) => l.id));
  const listOf = (id: string | null) => (id && known.has(id) ? id : null);
  const items = allItems.filter((i) => picked === undefined || listOf(i.listId) === picked);
  const query = picked === undefined ? "" : `liste=${picked ?? UNFILED}`;
  const events = !store && pickedList ? await listOccurrences(pool, now, startOfLocalDay(addDays(today, 60))) : [];
  const eventOptions = [...new Map(events.filter((e) => e.status !== "cancelled").map((e) => [e.eventId, e])).values()].map((e) => ({
    id: e.eventId,
    label: `${e.title} · ${formatDay(localDate(e.start))}${e.allDay ? "" : ` à ${localTime(e.start)}`}`,
  }));
  // Le rendez-vous déjà relié reste dans le menu, même s'il est plus loin que 60 jours ou passé.
  if (pickedList?.event && !eventOptions.some((o) => o.id === pickedList.event!.id)) {
    eventOptions.unshift({ id: pickedList.event.id, label: `${pickedList.event.title} · ${when(pickedList.event)}` });
  }
  const openAll = allItems.filter((i) => !i.done);
  const tabs: ListTab[] = [
    { listId: undefined, name: "Tout", href: "/courses", count: openAll.length, current: picked === undefined },
    {
      listId: null,
      name: UNFILED_LABEL,
      href: `/courses?liste=${UNFILED}`,
      count: openAll.filter((i) => listOf(i.listId) === null).length,
      current: picked === null,
    },
    ...lists.map((l) => ({
      listId: l.id,
      name: l.name,
      href: `/courses?liste=${l.id}`,
      count: l.open,
      current: picked === l.id,
      note: l.event ? when(l.event) : undefined,
    })),
  ];
  const shownName = pickedList ? pickedList.name : picked === null ? UNFILED_LABEL : null;
  const open = items.filter((i) => !i.done);
  // Le panier : ce qui a été coché pendant ces courses (moins de douze heures).
  const basket = items.filter((i) => i.inBasket);
  const backHref = query ? `/courses?${query}` : "/courses";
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
          lists={lists.map((l) => ({ id: l.id, name: l.name }))}
          target={picked ?? null}
          mixed={picked === undefined && lists.length > 0}
          aisleOrder={pickedList?.aisles}
          items={items.map((i) => ({
            id: i.id,
            label: i.label,
            quantity: i.quantity,
            addedBy: i.addedBy,
            done: i.done,
            aisle: i.aisle,
            inBasket: i.inBasket,
            listId: listOf(i.listId),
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
          <h1 className="page-title">
            {finishing ? "Courses finies" : ""}
            {finishing && shownName ? ` : ${shownName}` : ""}
            {finishing ? "" : shownName ? `Courses : ${shownName}` : "Liste de courses"}
          </h1>
          <p className="page-intro" style={{ marginBottom: 0 }}>
            {open.length === 0
              ? "Rien à acheter"
              : `${open.length} article${open.length > 1 ? "s" : ""} à acheter, rangé${open.length > 1 ? "s" : ""} par rayon`}
            . À transmettre à la maison comme tu veux : SYLAS n&apos;envoie rien.
          </p>
        </div>
        {finishing ? null : store ? (
          <div className="cluster">
            {basket.length > 0 && (
              <Link className="btn primary" href={`/courses?fini=1${query ? `&${query}` : ""}`}>
                Courses finies
              </Link>
            )}
            <Link className="btn" href={backHref}>
              Quitter le mode magasin
            </Link>
          </div>
        ) : (
          open.length > 0 && (
            <Link className="btn primary" href={`/courses?magasin=1${query ? `&${query}` : ""}`}>
              Mode magasin
            </Link>
          )
        )}
      </div>
      {finishing ? (
        <section className="panel" aria-labelledby="fini">
          <h2 id="fini" className="lbl">
            <span>Dans le panier</span>
            <span>{basket.length}</span>
          </h2>
          <FinishShopping
            basket={basket.map((i) => ({ id: i.id, label: i.label, quantity: i.quantity, consumable: i.consumableId !== null }))}
            left={open.map((i) => ({ id: i.id, label: i.label }))}
            scope={picked === undefined ? undefined : (picked ?? UNFILED)}
            back={backHref}
            today={today}
          />
        </section>
      ) : store ? (
        list
      ) : (
        <div className="tasks-layout">
          <div className="stack tasks-main">
            <ShoppingListTabs tabs={tabs} />
            {list}
          </div>
          <aside className="tasks-side" aria-label="Autour des courses">
            {budget && (
              <section className="panel" aria-labelledby="budget-courses">
                <h2 id="budget-courses" className="lbl">
                  <span>Budget courses · {monthLabel(budget.month)}</span>
                </h2>
                <p style={{ marginTop: 0 }}>
                  {formatCents(budget.spentCents)} dépensés
                  {budget.budgetedCents > 0 ? ` sur ${formatCents(budget.budgetedCents)} prévus` : ""}.
                </p>
                <p className="tiny muted" style={{ marginTop: 0 }}>
                  {budget.balanceCents < 0
                    ? `Dépassé de ${formatCents(-budget.balanceCents)}.`
                    : `Reste ${formatCents(budget.balanceCents)}, report compris.`}{" "}
                  Lu dans ton budget ({budget.categories.join(", ")}), d&apos;après la banque : un achat d&apos;aujourd&apos;hui n&apos;y
                  est pas encore.
                </p>
                <Link className="tiny" href="/finances">
                  Ouvrir Finances
                </Link>
              </section>
            )}
            {pickedList && (
              <section className="panel" aria-labelledby="cette-liste">
                <h2 id="cette-liste" className="lbl">
                  <span>Cette liste</span>
                </h2>
                {pickedList.event ? (
                  <p style={{ marginTop: 0 }}>
                    <Link href={`/agenda/evenements/${pickedList.event.id}`}>{pickedList.event.title}</Link>
                    <span className="tiny muted"> · {when(pickedList.event)}</span>
                  </p>
                ) : (
                  <p className="tiny muted" style={{ marginTop: 0 }}>
                    Relie-la à un rendez-vous de l&apos;agenda : en l&apos;ouvrant, tu retrouveras la liste.
                  </p>
                )}
                <ShoppingListSettings
                  id={pickedList.id}
                  name={pickedList.name}
                  eventId={pickedList.event?.id ?? null}
                  events={eventOptions}
                  aisles={pickedList.aisles}
                />
              </section>
            )}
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
