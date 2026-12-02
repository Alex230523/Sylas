import Link from "next/link";
import { Panel } from "@/components/hud";
import { formatDateTime } from "@/components/format";
import { ApiKeyForm, BudgetForm, WeatherForm } from "@/components/settings/ai-settings";
import { purposeLabel } from "@/ai/models";
import { getAiSettings, monthUsage, recentAiCalls } from "@/ai/settings";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Réglages de l'IA" };

const usd = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "USD", maximumFractionDigits: 3 });

/**
 * Réglages › IA (ADR 0017) : clé Claude, plafond par mois civil, dépense par
 * usage, derniers appels (jamais leur contenu), lieu de la météo.
 */
export default async function AiSettingsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [settings, usage, calls] = await Promise.all([getAiSettings(pool), monthUsage(pool), recentAiCalls(pool, 15)]);
  const share = settings.monthlyBudgetUsd > 0 ? Math.min(100, Math.round((usage.spentUsd / settings.monthlyBudgetUsd) * 100)) : 100;
  return (
    <div className="stack">
      <div>
        <Link className="lnk" href="/reglages">
          ← Réglages
        </Link>
        <h1 className="page-title">IA</h1>
        <p className="page-intro">
          Claude trie les mails (Haiku), rédige brouillons et briefings, et répond dans l&apos;assistant (Sonnet). Les données sensibles
          (IBAN, numéros de carte, de registre national ou de passeport) sont masquées avant l&apos;envoi ; Anthropic n&apos;entraîne pas
          ses modèles avec.
        </p>
      </div>
      <div className="g">
        <Panel id="cle" title="Clé Claude" span={6}>
          <ApiKeyForm source={settings.keySource} hint={settings.keyHint} />
        </Panel>
        <Panel id="budget" title="Plafond du mois" span={6} aside={<b>{share} %</b>}>
          <p>
            {usd.format(usage.spentUsd)} dépensés sur {usd.format(settings.monthlyBudgetUsd)} ({usage.calls} appel(s) ce mois-ci). Au-delà
            du plafond, SYLAS n&apos;appelle plus Claude jusqu&apos;au 1er.
          </p>
          <div className="bar" aria-hidden="true">
            <span style={{ width: `${share}%` }} />
          </div>
          <BudgetForm budget={settings.monthlyBudgetUsd} />
        </Panel>
        <Panel id="usages" title="Dépense par usage" span={6}>
          {usage.byPurpose.length === 0 ? (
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
                    Coût
                  </th>
                </tr>
              </thead>
              <tbody>
                {usage.byPurpose.map((p) => (
                  <tr key={p.purpose}>
                    <td>{p.label}</td>
                    <td className="num">{p.calls}</td>
                    <td className="num">{usd.format(p.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel id="meteo" title="Météo du briefing" span={6}>
          <WeatherForm place={settings.weather} />
          <p className="tiny muted">Open-Meteo, gratuit et sans compte : seules des coordonnées arrondies au kilomètre sont envoyées.</p>
        </Panel>
      </div>
      <section className="panel" aria-labelledby="appels">
        <h2 id="appels" className="lbl">
          <span>◢ Derniers appels</span>
          <span>sans leur contenu</span>
        </h2>
        {calls.length === 0 ? (
          <p className="empty">Aucun appel pour l&apos;instant.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Quand</th>
                  <th scope="col">Usage</th>
                  <th scope="col">Modèle</th>
                  <th scope="col">État</th>
                  <th scope="col" className="num">
                    Jetons (entrée / sortie)
                  </th>
                  <th scope="col" className="num">
                    Coût
                  </th>
                </tr>
              </thead>
              <tbody>
                {calls.map((c) => (
                  <tr key={c.id}>
                    <td className="mono tiny">{formatDateTime(c.at)}</td>
                    <td>{purposeLabel(c.purpose)}</td>
                    <td className="mono tiny">{c.model}</td>
                    <td>{c.status === "ok" ? "OK" : c.status === "refused" ? "Refus" : `Erreur${c.error ? ` : ${c.error}` : ""}`}</td>
                    <td className="num mono tiny">
                      {c.input_tokens} / {c.output_tokens}
                    </td>
                    <td className="num mono tiny">{usd.format(Number(c.cost_usd))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
