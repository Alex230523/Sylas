import { Panel, LinkButton } from "@/components/hud";
import { formatDateTime } from "@/components/format";
import { ApiKeyForm, WeatherForm } from "@/components/settings/ai-settings";
import { ProviderForm, RoutesTable, type ProviderView, type RouteView } from "@/components/settings/ai-routing";
import { listOllamaModels } from "@/ai/ollama";
import { CATEGORY_LABELS, DATA_CATEGORIES, PROVIDERS, PURPOSE_DATA, targetKey } from "@/ai/policy";
import { listRoutes, loadProviders } from "@/ai/routing";
import { readSetting } from "@/lib/env";
import { aiReservedEur, effectiveAiCapEur, fixedCostsEur, readBudgetSettings } from "@/ai/budget";
import { MODELS, PURPOSES, purposeLabel } from "@/ai/models";
import { getAiSettings, monthUsage, recentAiCalls } from "@/ai/settings";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsAdvanced, SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Réglages de l'IA" };

const eur = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 3 });

/**
 * Réglages › IA (ADR 0017) : clé Claude, dépense par usage, derniers appels
 * (jamais leur contenu), lieu de la météo. Le plafond, en euros, se règle
 * dans Réglages › Budget (ADR 0044) ; il est rappelé ici.
 */
export default async function AiSettingsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [settings, usage, calls, budget, fixed, reserved] = await Promise.all([
    getAiSettings(pool),
    monthUsage(pool),
    recentAiCalls(pool, 15),
    readBudgetSettings(pool),
    fixedCostsEur(pool),
    aiReservedEur(pool),
  ]);
  const capEur = effectiveAiCapEur(budget, fixed);
  const [providers, routes] = await Promise.all([loadProviders(pool), listRoutes(pool)]);
  const ollama = providers.find((p) => p.id === "ollama")!;
  // Les modèles installés, pour les proposer ; Ollama absent ou éteint n'empêche pas la page de s'ouvrir.
  const ollamaModels = ollama.enabled && ollama.baseUrl ? await listOllamaModels(ollama.baseUrl, fetch, 2000).catch(() => []) : [];
  const targets = [
    ...Object.values(MODELS).map((m) => ({ value: `anthropic:${m}`, label: `Claude · ${m}` })),
    ...ollamaModels.map((m) => ({ value: `ollama:${m}`, label: `Ollama · ${m}` })),
  ];
  // Une route vers un modèle qu'on ne voit plus (Ollama éteint) reste affichée telle quelle.
  for (const { route } of routes) {
    for (const t of [route.primary, route.fallback]) {
      if (t && !targets.some((x) => x.value === targetKey(t)))
        targets.push({ value: targetKey(t), label: `${PROVIDERS[t.provider].label} · ${t.model}` });
    }
  }
  const providerViews: ProviderView[] = providers.map((p) => ({
    id: p.id,
    label: PROVIDERS[p.id].label,
    enabled: p.enabled,
    categories: p.categories,
    baseUrl: p.baseUrl,
    urlFromServer: p.id === "ollama" && readSetting(process.env, "SYLAS_OLLAMA_URL") !== undefined,
  }));
  const routeViews: RouteView[] = routes.map(({ purpose, route, custom }) => ({
    purpose,
    label: PURPOSES[purpose].label,
    data: PURPOSE_DATA[purpose].map((c) => CATEGORY_LABELS[c].toLowerCase()),
    primary: targetKey(route.primary),
    fallback: route.fallback ? targetKey(route.fallback) : null,
    custom,
    defaultModel: PURPOSES[purpose].model,
  }));
  const categories = DATA_CATEGORIES.map((c) => ({ id: c, label: CATEGORY_LABELS[c] }));
  const share = capEur > 0 ? Math.min(100, Math.round((usage.spentEur / capEur) * 100)) : 100;
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">IA</h1>
        <p className="page-intro">
          Claude trie les mails (Haiku), rédige brouillons et briefings, et répond dans l&apos;assistant (Sonnet). Les données sensibles
          (IBAN, numéros de carte, de registre national ou de passeport) sont masquées avant l&apos;envoi ; Anthropic n&apos;entraîne pas
          ses modèles avec.
        </p>
      </div>
      <SettingsStage stage="etat">
        <Panel id="budget" title="Plafond du mois" span={6} aside={<b>{share} %</b>}>
          <p>
            {eur.format(usage.spentEur)} dépensés sur {eur.format(capEur)} ({usage.calls} appel(s) ce mois-ci
            {reserved > 0 ? `, ${eur.format(reserved)} retenus par les appels en cours` : ""}). Au-delà du plafond, SYLAS n&apos;appelle
            plus Claude jusqu&apos;au 1er.
          </p>
          <div className="bar" aria-hidden="true">
            <span style={{ width: `${share}%` }} />
          </div>
          <LinkButton href="/reglages/budget">Régler le plafond dans Budget</LinkButton>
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
                    Coût (€ TTC)
                  </th>
                </tr>
              </thead>
              <tbody>
                {usage.byPurpose.map((p) => (
                  <tr key={p.purpose}>
                    <td>{p.label}</td>
                    <td className="num">{p.calls}</td>
                    <td className="num">{eur.format(p.costEur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </SettingsStage>
      <SettingsStage stage="branchements">
        <Panel id="cle" title="Clé Claude" span={12}>
          <ApiKeyForm source={settings.keySource} hint={settings.keyHint} />
        </Panel>
        <Panel id="fournisseurs" title="Fournisseurs" span={12}>
          <p className="tiny soft">
            Ce qui part chez un fournisseur se décide par catégorie de données, pas par le masquage. Ollama tourne sur ton Mac ou le NAS :
            rien ne quitte ton réseau, rien n&apos;est facturé. Les changements demandent une connexion récente.
          </p>
          <div className="g">
            {providerViews.map((p) => (
              <div key={p.id} className="s6 stack" style={{ gap: 6 }}>
                <h3 className="tiny mono">{p.label}</h3>
                <ProviderForm provider={p} categories={categories} />
              </div>
            ))}
          </div>
        </Panel>
      </SettingsStage>
      <SettingsStage stage="comportement">
        <Panel id="routage" title="Modèle de chaque usage" span={12}>
          <p className="tiny soft">
            Par défaut, chaque usage garde son modèle Claude. Un modèle local ne s&apos;adopte qu&apos;après le jeu de test du tri (npm run
            ai:eval -- --modele ollama:…). Le secours sert quand le premier fournisseur est en panne, jamais après un refus.
          </p>
          <RoutesTable routes={routeViews} targets={targets} />
        </Panel>
        <Panel id="meteo" title="Météo du briefing" span={6}>
          <WeatherForm place={settings.weather} />
          <p className="tiny muted">Open-Meteo, gratuit et sans compte : seules des coordonnées arrondies au kilomètre sont envoyées.</p>
        </Panel>
      </SettingsStage>
      <SettingsAdvanced summary="Les derniers appels à l'IA, sans leur contenu.">
        <section className="panel s12" aria-labelledby="appels">
          <h2 id="appels" className="lbl">
            <span>Derniers appels</span>
            <span>sans leur contenu</span>
          </h2>
          {calls.length === 0 ? (
            <p className="empty">Aucun appel pour l&apos;instant.</p>
          ) : (
            <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Derniers appels">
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
                      Coût (€ TTC)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {calls.map((c) => (
                    <tr key={c.id}>
                      <td className="mono tiny">{formatDateTime(c.at)}</td>
                      <td>{purposeLabel(c.purpose)}</td>
                      <td className="mono tiny">
                        {c.provider === "anthropic" ? "" : `${c.provider} · `}
                        {c.model}
                      </td>
                      <td>{c.status === "ok" ? "OK" : c.status === "refused" ? "Refus" : `Erreur${c.error ? ` : ${c.error}` : ""}`}</td>
                      <td className="num mono tiny">
                        {c.input_tokens} / {c.output_tokens}
                      </td>
                      <td className="num mono tiny">{eur.format(Number(c.cost_eur))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </SettingsAdvanced>
    </div>
  );
}
