import { formatDayLong } from "@/components/format";
import { Panel } from "@/components/hud";
import { CapsForm, FixedCostActions, FixedCostForm, PriceForm } from "@/components/settings/budget-settings";
import { listModelPrices } from "@/ai/prices";
import { FIXED_COST_KIND_LABELS, monthBudget } from "@/domains/budget/budget";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsAdvanced, SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Budget" };

const eur = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" });
const eur3 = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 3 });
const num = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 4 });

/**
 * Réglages › Budget (lot 13, ADR 0044) : ce que SYLAS coûte ce mois-ci, en
 * euros TTC, contre un plafond strict qui couvre les coûts fixes ET l'IA.
 * Tout ce qui s'affiche vient de mesures (journal des appels) ou de ce
 * qu'Alex a saisi (coûts fixes) : rien n'est simulé.
 */
export default async function BudgetPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [budget, prices] = await Promise.all([monthBudget(pool), listModelPrices(pool)]);
  const { settings } = budget;
  const share = settings.monthlyCapEur > 0 ? Math.min(100, Math.round((budget.totalEur / settings.monthlyCapEur) * 100)) : 100;
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Budget</h1>
        <p className="page-intro">
          Tout ce que SYLAS coûte par mois, TTC : serveur, stockage, abonnements et IA. Le plafond est strict : l&apos;IA ne dépense que ce
          que les coûts fixes laissent.
        </p>
      </div>
      {budget.fixedOverCap && (
        <p className="alert" role="alert" data-tone="critical">
          Les coûts fixes ({eur.format(budget.fixedEur)}) dépassent le plafond de {eur.format(settings.monthlyCapEur)} : l&apos;IA est à
          l&apos;arrêt jusqu&apos;à ce que tu baisses un coût ou montes le plafond.
        </p>
      )}
      <SettingsStage stage="etat">
        <Panel id="mois" title="Ce mois-ci" span={6} aside={<b>{share} %</b>}>
          <p>
            <b>{eur.format(budget.totalEur)}</b> engagés sur {eur.format(settings.monthlyCapEur)}.
          </p>
          <div className="bar" aria-hidden="true">
            <span style={{ width: `${share}%` }} />
          </div>
          <dl className="facts">
            <dt>Coûts fixes</dt>
            <dd>{eur.format(budget.fixedEur)}</dd>
            <dt>IA</dt>
            <dd>
              {eur3.format(budget.aiSpentEur)} sur {eur.format(budget.aiCapEur)}
              {budget.aiReservedEur > 0 ? ` (${eur3.format(budget.aiReservedEur)} retenus par les appels en cours)` : ""}
            </dd>
            <dt>Fin du mois, au rythme actuel</dt>
            <dd>{eur.format(budget.totalForecastEur)}</dd>
          </dl>
        </Panel>
        <Panel id="ia-usages" title="IA par usage" span={6}>
          {budget.usage.byPurpose.length === 0 ? (
            <p className="empty">Aucun appel ce mois-ci.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Usage</th>
                  <th scope="col" className="num">
                    Appels
                  </th>
                  <th scope="col" className="num">
                    Coût (TTC)
                  </th>
                </tr>
              </thead>
              <tbody>
                {budget.usage.byPurpose.map((p) => (
                  <tr key={p.purpose}>
                    <td>{p.label}</td>
                    <td className="num">{p.calls}</td>
                    <td className="num">{eur3.format(p.costEur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </SettingsStage>
      <SettingsStage stage="comportement">
        <Panel id="plafonds" title="Plafonds" span={12}>
          <CapsForm settings={settings} />
          <p className="tiny muted">
            L&apos;IA reçoit le plus petit de sa part et de ce qui reste après les coûts fixes. L&apos;API est facturée en dollars : un taux
            de 1 surestime un peu la dépense, par prudence.
          </p>
        </Panel>
        <section className="panel s12" aria-labelledby="fixes">
          <h2 id="fixes" className="lbl">
            <span>Coûts fixes</span>
            <span>{eur.format(budget.fixedEur)} par mois</span>
          </h2>
          {budget.fixedCosts.length === 0 ? (
            <p className="empty">Aucun coût fixe : ajoute le serveur et le stockage dès qu&apos;ils existent.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Nom</th>
                    <th scope="col">Sorte</th>
                    <th scope="col" className="num">
                      Par mois (TTC)
                    </th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {budget.fixedCosts.map((c) => (
                    <tr key={c.id} data-inactive={c.active ? undefined : "true"}>
                      <td>
                        {c.label}
                        {c.active ? "" : " (suspendu)"}
                      </td>
                      <td>{FIXED_COST_KIND_LABELS[c.kind]}</td>
                      <td className="num">{eur.format(c.monthlyEur)}</td>
                      <td>
                        <FixedCostActions id={c.id} label={c.label} active={c.active} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <FixedCostForm />
        </section>
      </SettingsStage>
      <SettingsAdvanced summary="Les prix publiés par le fournisseur, modèle par modèle.">
        <Panel id="prix" title="Prix des modèles" span={12}>
          <p className="tiny muted">Dollars US par million de jetons, hors taxes, tels que publiés par le fournisseur.</p>
          {prices.map((p) => (
            <details key={p.model}>
              <summary className="lnk">
                {p.model} · {num.format(p.base.input)} $ / {num.format(p.base.output)} $ · relevé le {formatDayLong(p.checkedOn)}
              </summary>
              <PriceForm price={p} today={localDate()} />
              {p.long && (
                <p className="tiny muted">
                  Au-delà de {p.long.above.toLocaleString("fr-BE")} jetons d&apos;entrée : {num.format(p.long.price.input)} $ /{" "}
                  {num.format(p.long.price.output)} $ (grille inchangée ici).
                </p>
              )}
            </details>
          ))}
        </Panel>
      </SettingsAdvanced>
    </div>
  );
}
