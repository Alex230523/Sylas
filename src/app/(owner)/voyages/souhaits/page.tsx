import Link from "@/components/link";
import { formatDay, formatDayYear } from "@/components/format";
import { AddMenu } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { WishCreateForm } from "@/components/travel/wish-forms";
import { formatCents } from "@/domains/finances/format";
import { countriesByName, countryName } from "@/domains/travel/countries";
import {
  costPerDayCents,
  leftToSaveCents,
  readWishSort,
  savedPercent,
  sortWishes,
  whenLabel,
  WISH_PRIORITY_LABELS,
  WISH_SORT_LABELS,
  WISH_SORTS,
  WISH_STAGE_LABELS,
  wishHistory,
  wishTotals,
} from "@/domains/travel/wish-compare";
import { wishCalendarLabel } from "@/domains/travel/wish-calendar";
import { wishCompanionNames } from "@/domains/travel/wish-extras";
import { listWishes, wishesCalendar } from "@/domains/travel/wishes";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Liste de souhaits" };

/**
 * Liste de souhaits (atlas, lot 14) : les lieux où Alex veut aller, comparés
 * par priorité, moment, budget et coût par jour, puis le fil de ceux qui sont
 * devenus des voyages. Tout vient de ce qu'il a noté : une case vide s'écrit
 * « — », jamais zéro.
 */
export default async function WishesPage({ searchParams }: { searchParams: Promise<{ tri?: string | string[] }> }) {
  await requireOwnerPage();
  const today = localDate();
  const sort = readWishSort((await searchParams).tri);
  const wishes = await listWishes(getPool(), today);
  // Avec qui : seulement si le module Contacts est allumé, et seulement si quelqu'un est noté.
  const withWhom = (await wishCompanionNames(getPool())) ?? {};
  const showWith = wishes.some((w) => w.stage === "wish" && withWhom[w.placeId]?.length);
  // Agenda : chaque souhait qui vise une année, comparé aux jours déjà pris (autres voyages, longs événements).
  const calendar = await wishesCalendar(getPool(), wishes, today);
  const showCalendar = wishes.some((w) => w.stage === "wish" && calendar.byPlace[w.placeId]?.state !== "none");
  const open = sortWishes(
    wishes.filter((w) => w.stage === "wish"),
    sort,
  );
  const planned = sortWishes(
    wishes.filter((w) => w.stage === "planned"),
    "quand",
  );
  const done = wishes.filter((w) => w.stage === "done" && w.wishedOn !== null);
  const totals = wishTotals(wishes);
  const dash = <span className="soft">—</span>;

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Liste de souhaits</h1>
          <p className="page-intro">
            Les lieux où tu veux aller un jour. Compare-les, puis fais d&apos;un souhait un voyage quand il est mûr.
          </p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter",
              label: "Ajouter un souhait",
              title: "Ajouter un souhait",
              wide: true,
              content: <WishCreateForm countries={countriesByName()} year={Number(today.slice(0, 4))} />,
            },
          ]}
        />
      </div>
      <div className="g">
        <Panel id="comparer" title="Comparer mes souhaits" aside={<b>{open.length}</b>} span={12}>
          {open.length === 0 ? (
            <Empty>Aucun souhait pour l&apos;instant. Ajoute-en un ci-dessous, ou marque un lieu « Souhait » depuis sa fiche.</Empty>
          ) : (
            <>
              <nav aria-label="Trier les souhaits" className="cluster tiny">
                <span className="soft">Trier par</span>
                {WISH_SORTS.map((key) =>
                  key === sort ? (
                    <b key={key} aria-current="true">
                      {WISH_SORT_LABELS[key]}
                    </b>
                  ) : (
                    <Link key={key} href={key === "priorite" ? "/voyages/souhaits" : `/voyages/souhaits?tri=${key}`}>
                      {WISH_SORT_LABELS[key]}
                    </Link>
                  ),
                )}
              </nav>
              <div className="table-wrap">
                <table className="table">
                  <caption className="sr">Souhaits de voyage, triés par {WISH_SORT_LABELS[sort].toLowerCase()}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Lieu</th>
                      <th scope="col">Priorité</th>
                      <th scope="col">Quand</th>
                      <th scope="col">Durée</th>
                      <th scope="col">Budget</th>
                      <th scope="col">Par jour</th>
                      <th scope="col">Mis de côté</th>
                      {showCalendar && <th scope="col">Agenda</th>}
                      {showWith && <th scope="col">Avec</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {open.map((w) => {
                      const perDay = costPerDayCents(w);
                      const share = savedPercent(w);
                      const left = leftToSaveCents(w);
                      const fit = calendar.byPlace[w.placeId];
                      const fitLabel = fit ? wishCalendarLabel(fit) : null;
                      return (
                        <tr key={w.placeId}>
                          <th scope="row" style={{ textAlign: "left" }}>
                            <Link href={`/voyages/lieux/${w.placeId}#souhait`}>{w.name}</Link>
                            {w.countryCode && <span className="tiny soft"> · {countryName(w.countryCode)}</span>}
                          </th>
                          <td>{w.priority ? WISH_PRIORITY_LABELS[w.priority] : dash}</td>
                          <td>{whenLabel(w) ?? dash}</td>
                          <td className="mono">{w.days ? `${w.days} j` : dash}</td>
                          <td className="mono">{w.budgetCents !== null ? formatCents(w.budgetCents) : dash}</td>
                          <td className="mono">{perDay !== null ? formatCents(perDay) : dash}</td>
                          <td className="mono">
                            {w.savedCents !== null ? formatCents(w.savedCents) : dash}
                            {share !== null && left !== null && (
                              <span className="tiny soft">
                                {" "}
                                · {share} %{left > 0 ? `, reste ${formatCents(left)}` : ""}
                              </span>
                            )}
                          </td>
                          {showCalendar && (
                            <td>
                              {fitLabel ?? dash}
                              {fit?.state === "open" && fit.free && fit.takenDays > 0 && (
                                <span className="tiny soft">
                                  {" "}
                                  · du {formatDay(fit.free.from)} au {formatDayYear(fit.free.to)}
                                </span>
                              )}
                            </td>
                          )}
                          {showWith && <td>{withWhom[w.placeId]?.join(", ") ?? dash}</td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="tiny soft" style={{ margin: 0 }}>
                {totals.withBudget === 0
                  ? "Aucun budget noté."
                  : `Budgets notés (${totals.withBudget} sur ${totals.count}, voyages prévus compris) : ${formatCents(totals.budgetCents)}, dont ${formatCents(totals.savedCents)} mis de côté.`}{" "}
                Le coût par jour est le budget divisé par la durée. Un souhait sans valeur se range après les autres.
              </p>
              {showCalendar && (
                <p className="tiny soft" style={{ margin: 0 }}>
                  Agenda (estimation) : dans la période visée — la saison de l&apos;année dite, ou l&apos;année entière —, un jour est pris
                  par un autre voyage daté{calendar.agendaRead ? " ou par un événement de l'agenda de plus d'une journée" : ""}. « Tient » :
                  la durée voulue entre dans la plus longue suite de jours libres. Rendez-vous courts, jours fériés et travail ne comptent
                  pas.
                  {!calendar.agendaRead && " Le module Agenda est éteint : seuls les voyages sont comptés."} Sans année visée : un tiret.
                </p>
              )}
            </>
          )}
        </Panel>

        <Panel id="prevus" title="Devenus des voyages" aside={<b>{planned.length}</b>} span={6}>
          {planned.length === 0 ? (
            <Empty>Aucun souhait n&apos;est encore un voyage prévu.</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {planned.map((w) => (
                <li key={w.placeId}>
                  <Link href={`/voyages/lieux/${w.placeId}#souhait`}>{w.name}</Link>
                  {w.trip ? (
                    <>
                      {" "}
                      → <Link href={`/voyages/${w.trip.id}`}>{w.trip.title}</Link>
                      <span className="tiny soft"> · {w.trip.startsOn ? `départ le ${formatDayYear(w.trip.startsOn)}` : "sans dates"}</span>
                    </>
                  ) : (
                    <span className="tiny soft"> · étape d&apos;un voyage</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel id="realises" title="Souhaits réalisés" aside={<b>{done.length}</b>} span={6}>
          {done.length === 0 ? (
            <Empty>Un souhait passe ici quand le voyage est fait.</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {done.map((w) => (
                <li key={w.placeId}>
                  <Link href={`/voyages/lieux/${w.placeId}#souhait`}>{w.name}</Link>
                  <span className="tiny soft">
                    {" "}
                    ·{" "}
                    {wishHistory(w)
                      .map((step) => `${WISH_STAGE_LABELS[step.stage].toLowerCase()}${step.on ? ` le ${formatDayYear(step.on)}` : ""}`)
                      .join(" → ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
