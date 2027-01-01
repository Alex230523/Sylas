import Link from "@/components/link";
import { formatDay, formatTime } from "@/components/format";
import { AddMenu } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { TicketActions, TicketForm } from "@/components/memory/hall-forms";
import { localDate } from "@/lib/time";
import { formatCents } from "@/domains/finances/format";
import { TICKET_CATEGORIES, TICKET_LABELS, ticketLabel } from "@/domains/halloffame/format";
import { listTickets, ticketFilterSchema, ticketYears, type Ticket } from "@/domains/halloffame/tickets";
import { countriesByName, countryName } from "@/domains/travel/countries";
import { listTrips } from "@/domains/travel/trips";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { TargetMark } from "@/components/target-mark";

export const metadata = { title: "Billets" };

const clock = (at: Date | null) =>
  at
    ? new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Brussels" }).format(at)
    : null;

/**
 * Billets (lot 6, ADR 0031) : ciné, concerts, matchs, vols, trains, hôtels.
 * Ceux des mails de réservation arrivent par une proposition à valider ; les
 * autres s'ajoutent ici. Un billet daté pendant un voyage s'y rattache seul.
 */
export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ annee?: string; sorte?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const params = await searchParams;
  const filter = ticketFilterSchema.parse({ year: params.annee || undefined, category: params.sorte || undefined });
  const [upcoming, past, years, trips] = await Promise.all([
    listTickets(pool, { ...filter, when: "a-venir" }, today),
    listTickets(pool, { ...filter, when: "passes" }, today),
    ticketYears(pool),
    listTrips(pool, today),
  ]);
  const categories = TICKET_CATEGORIES.map((id) => ({ id, label: TICKET_LABELS[id].one }));
  const countries = countriesByName();
  const tripOptions = trips.map((t) => ({ id: t.id, label: t.title }));

  const line = (t: Ticket) => (
    <li key={t.id} id={`billet-${t.id}`} className="stack" style={{ gap: 2 }}>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <span>
          <strong>{t.title}</strong>
          <span className="tiny soft"> · {ticketLabel(t.category)}</span>
        </span>
        <span className="mono tiny">
          {formatDay(t.startsOn)}
          {t.startsAt ? ` ${formatTime(t.startsAt)}` : ""}
        </span>
      </div>
      <p className="tiny soft" style={{ margin: 0 }}>
        {[t.venue, t.city, t.countryCode ? countryName(t.countryCode) : null].filter(Boolean).join(", ") || "Lieu non précisé"}
        {t.priceCents !== null ? ` · ${formatCents(t.priceCents)}` : ""}
        {t.tripId && t.tripTitle ? (
          <>
            {" · "}
            <Link href={`/voyages/${t.tripId}`}>{t.tripTitle}</Link>
          </>
        ) : null}
        {t.source === "mail" && t.mailItemId ? (
          <>
            {" · "}
            <Link href={`/mails/${t.mailItemId}`}>mail d&apos;origine</Link>
          </>
        ) : null}
        {t.eventItemId ? (
          <>
            {" · "}
            <Link href={`/agenda/evenements/${t.eventItemId}`}>agenda</Link>
          </>
        ) : null}
      </p>
      <TicketActions
        ticket={{
          id: t.id,
          title: t.title,
          category: t.category,
          venue: t.venue,
          city: t.city,
          countryCode: t.countryCode,
          startsOn: t.startsOn,
          startsTime: clock(t.startsAt),
          endsOn: t.endsOn,
          endsTime: clock(t.endsAt),
          price: t.priceCents === null ? null : t.priceCents / 100,
          tripId: t.tripId,
          notes: t.notes,
        }}
        categories={categories}
        countries={countries}
        trips={tripOptions}
      />
    </li>
  );

  return (
    <div className="stack">
      <TargetMark />
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Billets</h1>
          <p className="page-intro">
            Tes sorties et tes réservations. Un mail de billet est lu par Claude, puis SYLAS te propose de tout ranger d&apos;un clic (
            <Link href="/assistant#propositions">propositions</Link>).
          </p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter",
              label: "Ranger un billet",
              title: "Ranger un billet",
              wide: true,
              content: <TicketForm categories={categories} countries={countries} trips={tripOptions} />,
            },
          ]}
        />
      </div>
      <form className="cluster" style={{ alignItems: "flex-end" }} method="get" aria-label="Filtrer les billets">
        <label className="field">
          <span>Année</span>
          <select className="select" name="annee" defaultValue={filter.year ? String(filter.year) : ""}>
            <option value="">Toutes</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Sorte</span>
          <select className="select" name="sorte" defaultValue={filter.category ?? ""}>
            <option value="">Toutes</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn">
          Filtrer
        </button>
      </form>
      <div className="g">
        <Panel id="a-venir" title="À venir" aside={<b>{upcoming.length}</b>} span={6}>
          {upcoming.length === 0 ? (
            <Empty>Aucun billet à venir.</Empty>
          ) : (
            <ul className="list" style={{ gap: 12 }}>
              {upcoming.map(line)}
            </ul>
          )}
        </Panel>
        <Panel id="passes" title="Souvenirs" aside={<b>{past.length}</b>} span={6}>
          {past.length === 0 ? (
            <Empty>Aucun billet passé{filter.year || filter.category ? " pour ce filtre" : ""}.</Empty>
          ) : (
            <ul className="list" style={{ gap: 12 }}>
              {past.map(line)}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
