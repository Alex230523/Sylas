import { formatDateTime } from "@/components/format";
import { Panel } from "@/components/hud";
import { FrameEditor, RecapButton } from "@/components/memory/hall-forms";
import { HallTabs } from "@/components/memory/tabs";
import { localDate } from "@/lib/time";
import { defaultFrameText, TICKET_LABELS, type TicketCategory } from "@/domains/halloffame/format";
import { getYearRecap, listRecaps, yearStats } from "@/domains/halloffame/recap";
import { countryName } from "@/domains/travel/countries";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Récap de l'année" };

const SOURCE = { claude: "proposé par Claude", sylas: "composé par SYLAS", alex: "écrit par toi" } as const;

/**
 * Récap de l'année (lot 6) : les chiffres (calculés le 31 décembre, ou ici
 * à la demande) et le texte à graver sur le cadre hexagonal de l'année.
 */
export default async function RecapPage({ searchParams }: { searchParams: Promise<{ annee?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const current = Number(today.slice(0, 4));
  const requested = Number((await searchParams).annee);
  const year = Number.isInteger(requested) && requested >= 2000 && requested <= 2100 ? requested : current;
  const [saved, recaps] = await Promise.all([getYearRecap(pool, year), listRecaps(pool)]);
  const stats = saved?.stats ?? (await yearStats(pool, year, today));
  const frame = saved?.frameText ?? defaultFrameText(stats);
  const tickets = (Object.entries(stats.tickets) as [TicketCategory, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const years = [...new Set([current, current - 1, ...recaps.map((r) => r.year)])].sort((a, b) => b - a);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Récap {year}</h1>
        <p className="page-intro">
          {saved
            ? `Calculé le ${formatDateTime(saved.computedAt)}.`
            : year === current
              ? "L'année jusqu'à aujourd'hui (le récap se calcule le 31 décembre)."
              : "Pas encore calculé."}
        </p>
      </div>
      <HallTabs current="/hall-of-fame/recap" />
      <nav className="cluster" aria-label="Années">
        {years.map((y) => (
          <a key={y} className="btn small" href={`/hall-of-fame/recap?annee=${y}`} aria-current={y === year ? "page" : undefined}>
            {y}
          </a>
        ))}
      </nav>
      <div className="g">
        <Panel id="chiffres" title="En chiffres" span={6}>
          <ul className="list" style={{ gap: 6 }}>
            <li className="row">
              <span>Pays</span>
              <span className="mono">{stats.countries.length}</span>
            </li>
            {stats.countries.length > 0 && <li className="tiny soft">{stats.countries.map(countryName).join(", ")}</li>}
            <li className="row">
              <span>Nouveaux pays</span>
              <span className="mono">{stats.newCountries.length}</span>
            </li>
            <li className="row">
              <span>Voyages</span>
              <span className="mono">
                {stats.trips} · {stats.travelNights} nuit{stats.travelNights > 1 ? "s" : ""}
              </span>
            </li>
            {tickets.map(([category, n]) => (
              <li key={category} className="row">
                <span>{TICKET_LABELS[category].one}</span>
                <span className="mono">{n}</span>
              </li>
            ))}
            <li className="row">
              <span>Séances de sport</span>
              <span className="mono">
                {stats.sportSessions} · {Math.round(stats.sportKm).toLocaleString("fr-BE")} km
              </span>
            </li>
            <li className="row">
              <span>Trophées</span>
              <span className="mono">{stats.trophies}</span>
            </li>
            <li className="row">
              <span>Rêves cochés</span>
              <span className="mono">{stats.bucketDone}</span>
            </li>
            <li className="row">
              <span>Livres lus</span>
              <span className="mono">{stats.booksRead ?? "lot 8"}</span>
            </li>
          </ul>
          <div style={{ marginTop: 12 }}>
            <RecapButton year={year} label={saved ? `Recalculer ${year}` : `Calculer le récap de ${year}`} />
          </div>
        </Panel>
        <Panel id="cadre" title="Le cadre de l'année" aside={<b>{saved?.frameSource ? SOURCE[saved.frameSource] : "aperçu"}</b>} span={6}>
          <div className="stack">
            <p className="frame-text" aria-label={`Texte du cadre ${year}`}>
              {frame}
            </p>
            {saved ? (
              <FrameEditor year={year} text={saved.frameSource === "alex" ? saved.frameText : null} />
            ) : (
              <p className="tiny soft">Calcule le récap pour pouvoir réécrire ce texte.</p>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
