import Link from "@/components/link";
import { SettingsHome } from "@/components/settings/settings-home";
import { missedFrom } from "@/connectors/missed";
import { listConnectors } from "@/connectors/store";
import { relayOverview } from "@/domains/messages/relay";
import { listReceipts } from "@/domains/sport/apple-health";
import { settingStates } from "@/domains/settings/states";
import { SETTING_PAGES, settingState } from "@/lib/settings/registry";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Réglages" };
export const dynamic = "force-dynamic";

/**
 * L'accueil des Réglages (01/01/2027, demande d'Alex) : les pages rangées en sept groupes, une recherche, l'état de
 * chaque service branché, et ce qui n'est pas passé remonté en haut. Aucune page n'a changé d'adresse ; la liste vit
 * dans `src/lib/settings/registry.ts`.
 */
export default async function SettingsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [connectors, receipts, relay, states] = await Promise.all([
    listConnectors(pool),
    listReceipts(pool, 1),
    relayOverview(pool),
    settingStates(pool),
  ]);
  // La même liste que le Centre des connecteurs : ici on la signale, là-bas on la répare (un seul endroit pour agir).
  const missed = missedFrom({ connectors, relay, lastReceipt: receipts[0]?.receivedAt ?? null });
  // Une page à connecteurs dit l'état de ses connecteurs ; les autres, ce que SYLAS sait lire d'elles.
  const rows = SETTING_PAGES.map((page) => ({ ...page, state: settingState(page, connectors) ?? states[page.href] ?? null }));

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Réglages</h1>
        <p className="page-intro">Tout ce qui se règle une fois. Une ligne par page, avec son état quand SYLAS le connaît.</p>
      </div>
      {missed.length > 0 && (
        <section className="panel" aria-labelledby="a-regler" data-tone="warning">
          <h2 id="a-regler" className="lbl">
            <span>À régler</span>
            <b>{missed.length}</b>
          </h2>
          <ul className="cluster settings-missed">
            {missed.map((item) => (
              <li key={item.id} className="pill" data-tone={item.tone}>
                {item.label}
              </li>
            ))}
          </ul>
          <p>
            <Link className="btn small" href="/connecteurs#pas-passe">
              Voir et relancer
            </Link>
          </p>
        </section>
      )}
      <SettingsHome rows={rows} />
    </div>
  );
}
