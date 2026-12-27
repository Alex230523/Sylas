import Link from "@/components/link";
import { Panel } from "../hud";
import { formatDay, formatAgo } from "../format";
import { formatCents, formatSignedCents } from "@/domains/finances/format";
import type { TodayFinance, TodayPerimeter } from "@/domains/finances/today";
import { perimeterFor } from "@/lib/today";
import type { ForecastCard, PlannedMovement } from "@/domains/finances/projection";

/**
 * Le bloc Finances de la page Aujourd'hui (plan unique 27, maquette M1) : solde (neutre), entrées
 * (vert), sorties (ambre) et prévu à la fin du mois (bleu) ; à gauche les dépenses par catégorie en
 * barres de couleur, à droite les prochains mouvements datés et signés, et l'accès bancaire à
 * renouveler. Les montants sont toujours écrits : une barre ne fait que répéter le chiffre à côté.
 */

/**
 * Couleurs des catégories, vérifiées (contraste ≥ 3:1 sur blanc, voisines distinctes en daltonisme).
 * La couleur suit le nom de la catégorie, pas son rang : « Courses » garde la sienne d'un mois à
 * l'autre. Le nom et le montant sont écrits à côté, la couleur n'est jamais la seule information.
 */
export const CATEGORY_COLORS = ["#1D4ED8", "#C2410C", "#7C3AED", "#0891B2", "#DB2777"] as const;
const NEUTRAL = "#6B7280";

function hashOf(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return h;
}

/** Une couleur par catégorie montrée, sans doublon tant qu'il en reste ; « Autres » et « À classer » en gris. */
export function categoryColors(names: readonly string[]): Map<string, string> {
  const used = new Set<number>();
  const out = new Map<string, string>();
  for (const name of names) {
    if (name === "Autres" || name === "À classer") {
      out.set(name, NEUTRAL);
      continue;
    }
    let slot = hashOf(name) % CATEGORY_COLORS.length;
    for (let i = 0; i < CATEGORY_COLORS.length && used.has(slot); i++) slot = (slot + 1) % CATEGORY_COLORS.length;
    used.add(slot);
    out.set(name, CATEGORY_COLORS[slot]!);
  }
  return out;
}

const NATURE: Record<ForecastCard["nature"], string> = { reel: "réel", prevu: "prévu", mixte: "réel + prévu" };
const SOURCE: Record<PlannedMovement["source"], string> = { actual: "Actual", facture: "facture reçue", abonnement: "abonnement estimé" };

function Cards({ cards }: { cards: ForecastCard[] }) {
  return (
    <dl className="money-kpis today-fin-cards">
      {cards.map((c) => (
        <div key={c.key} data-key={c.key} data-nature={c.nature}>
          <dt>
            {c.label} <span className="sr">({NATURE[c.nature]})</span>
          </dt>
          <dd className="mono fin-value">
            {c.sign ? `${c.sign} ` : ""}
            {formatCents(c.cents)}
          </dd>
          <dd className="money-note">{c.note}</dd>
        </div>
      ))}
    </dl>
  );
}

function Shell({
  id = "finances",
  monthName,
  aside,
  scope,
  hidden,
  children,
}: {
  id?: string;
  monthName: string;
  aside: React.ReactNode;
  /** Périmètre montré par ce bloc (`data-fin-scope`, lu par le filtre de casquette de TodayFrame). */
  scope?: string;
  hidden?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div data-fin-scope={scope} hidden={hidden} className="s12 today-fin-scope">
      <Panel id={id} title={`Finances · ${monthName}`} span={12} aside={aside}>
        {children}
      </Panel>
    </div>
  );
}

export function FinancesPanel({
  data,
  monthName,
  hat,
  hats,
  parents,
}: {
  data: TodayFinance;
  monthName: string;
  /** Casquette filtrée à l'ouverture (`?casquette=`) : le bon bloc est visible dès le premier rendu. */
  hat: string;
  hats: { id: string; label: string }[];
  parents: Record<string, string>;
}) {
  if (data.state === "off") return null;
  if (data.state === "empty") {
    return (
      <Shell monthName={monthName} aside={<Link href="/reglages/finances">Brancher</Link>}>
        <p className="soft">
          {data.reason === "no_budget" ? (
            <>
              Aucun budget d&apos;Actual en marche (pas encore branché, ou coupé). Branche-le ou rallume-le dans{" "}
              <Link href="/reglages/finances">Réglages › Finances</Link> : le solde, les entrées, les sorties et les dépenses du mois
              s&apos;afficheront ici.
            </>
          ) : (
            <>
              Budget branché, première lecture en attente : les chiffres arriveront après la première synchronisation (
              <Link href="/reglages/finances">Réglages › Finances</Link>).
            </>
          )}
        </p>
      </Shell>
    );
  }
  if (data.state === "error") {
    return (
      <Shell monthName={monthName} aside={<Link href="/finances">Ouvrir Finances</Link>}>
        <p role="status" className="alert" data-tone="warning">
          Les finances n&apos;ont pas pu être lues pour le moment. <Link href="/">Recharger la page</Link> ou ouvrir{" "}
          <Link href="/finances">Finances</Link>.
        </p>
      </Shell>
    );
  }
  const ids = data.perimeters.map((p) => p.id);
  const shown = perimeterFor(hat, ids, parents);
  const names = hats.filter((h) => !ids.includes(h.id) && !(parents[h.id] && ids.includes(parents[h.id]!)));
  return (
    <>
      {data.perimeters.map((p, i) => (
        <Shell
          key={p.id}
          id={i === 0 ? "finances" : `finances-${p.id}`}
          monthName={monthName}
          scope={p.id}
          hidden={shown !== p.id}
          aside={<Link href={`/finances?comptes=${encodeURIComponent(p.id)}`}>Ouvrir Finances</Link>}
        >
          <PerimeterBody p={p} />
        </Shell>
      ))}
      {/* Une casquette filtrée sans budget à elle : on le dit, au lieu de montrer les chiffres d'une autre. */}
      {names.length > 0 && (
        <Shell
          id="finances-sans-budget"
          monthName={monthName}
          scope=""
          hidden={shown !== null}
          aside={<Link href="/finances">Ouvrir Finances</Link>}
        >
          <p className="soft">
            Pas de budget pour cette casquette : rien à montrer sous ce filtre. Les autres comptes sont dans{" "}
            <Link href="/finances">Finances</Link>.
          </p>
        </Shell>
      )}
    </>
  );
}

function PerimeterBody({ p: data }: { p: TodayPerimeter }) {
  const bars = [...data.categories, ...(data.otherCents > 0 ? [{ name: "Autres", spentCents: data.otherCents }] : [])];
  const max = Math.max(1, ...bars.map((c) => c.spentCents));
  const colors = categoryColors(bars.map((b) => b.name));
  const broken = data.sources.filter((s) => s.broken);
  const budgets = data.sources.filter((s) => s.kind === "budget").map((s) => s.name);
  const budgetNames = budgets.some((n) => n !== data.label) ? budgets : [];
  const oldest = data.sources
    .map((s) => s.syncedAt)
    .filter((d): d is Date => d !== null)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  const link = `/finances?comptes=${encodeURIComponent(data.id)}`;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <p className="tiny soft">
        {data.label}
        {/* Le nom du budget seulement s'il dit autre chose que la casquette (« Perso » lu dans « Perso » ne s'écrit pas deux fois). */}
        {budgetNames.length > 0 && <> · budget {budgetNames.join(", ")}</>}
        {oldest && <> · lu {formatAgo(oldest)}</>}
        {" · "}reste du mois à ce jour {formatSignedCents(data.restCents)}
        {data.toClassify > 0 && (
          <>
            {" · "}
            <Link href="/finances/transactions?vue=a-classer">{data.toClassify} à classer</Link>
          </>
        )}
      </p>
      {data.partial && (
        <p role="status" className="alert" data-tone="warning">
          {broken.length === 1
            ? `Le budget « ${broken[0]!.name} » est en panne : ses chiffres datent de sa dernière lecture réussie.`
            : `${broken.length} budgets sont en panne : leurs chiffres datent de leur dernière lecture réussie.`}{" "}
          <Link href="/reglages/finances">Réglages › Finances</Link>
        </p>
      )}
      <Cards cards={data.cards} />
      <div className="today-fin-split">
        <div className="stack" style={{ gap: 8 }}>
          <h3 className="group-label">Dépenses par catégorie</h3>
          {bars.length === 0 ? (
            <p className="soft">Aucune dépense ce mois-ci pour l&apos;instant.</p>
          ) : (
            <ul className="spend-bars">
              {bars.map((c) => (
                <li key={c.name}>
                  <span className="spend-name">{c.name}</span>
                  <span className="spend-track" aria-hidden="true">
                    <span style={{ width: `${Math.max(2, Math.round((c.spentCents / max) * 100))}%`, background: colors.get(c.name) }} />
                  </span>
                  <span className="mono spend-amount">{formatCents(c.spentCents)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="stack" style={{ gap: 6 }}>
          <h3 className="group-label">À venir</h3>
          {data.upcoming.length === 0 ? (
            <p className="soft">Rien de prévu dans les 30 prochains jours.</p>
          ) : (
            <ul className="fin-upcoming">
              {data.upcoming.map((m, i) => (
                <li key={`${m.on}-${i}`}>
                  <span className="tiny soft">{formatDay(m.on)}</span>
                  <span>
                    {m.label}
                    <span className="tiny soft"> · {m.transfer ? "virement" : SOURCE[m.source]}</span>
                  </span>
                  <span className="mono" data-sign={m.amountCents > 0 ? "plus" : "minus"}>
                    {formatSignedCents(m.amountCents)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {data.moreUpcoming > 0 && (
            <Link className="tiny" href={link}>
              {data.moreUpcoming} autre{data.moreUpcoming > 1 ? "s" : ""} dans Finances
            </Link>
          )}
          {data.renewal && (
            <p className="alert" data-tone="warning">
              Connexion à la banque ({data.renewal.account}) :{" "}
              {data.renewal.reauth
                ? "la banque demande un nouveau consentement"
                : data.renewal.inDays < 0
                  ? `expirée depuis le ${formatDay(data.renewal.expiresOn)}`
                  : data.renewal.inDays === 0
                    ? "à renouveler aujourd'hui"
                    : `à renouveler dans ${data.renewal.inDays} jour${data.renewal.inDays > 1 ? "s" : ""}`}{" "}
              (tous les {data.renewal.everyDays} jours). Relie le compte à nouveau dans Actual, puis note la date dans{" "}
              <Link href="/reglages/finances#comptes">Réglages › Finances</Link>.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
