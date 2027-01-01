import Link from "@/components/link";
import { formatAgo } from "@/components/format";
import { Panel, StatusDot } from "@/components/hud";
import { HomeAssistantDisconnect, HomeAssistantForm, HomeRuleSettings } from "@/components/home/settings";
import { getHomeSettings, listEntities } from "@/domains/home/entities";
import { DEFAULT_AWAY_MESSAGE } from "@/domains/home/format";
import { homeAssistantStatus } from "@/connectors/home-accounts";
import { listConnectors } from "@/connectors/store";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Réglages · Maison" };

/**
 * Réglages › Maison (lot 9) : brancher Home Assistant, choisir les scènes de
 * la soirée Streameo et du mode absence, les boîtes qui répondent pendant un
 * voyage et le texte de leur réponse.
 */
export default async function HomeSettingsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [status, scenes, settings, connectors] = await Promise.all([
    homeAssistantStatus(pool),
    listEntities(pool, { domain: "scene" }),
    getHomeSettings(pool),
    listConnectors(pool),
  ]);
  const mailboxes = connectors.filter((c) => c.kind === "gmail" || c.kind === "outlook-graph").map((c) => ({ id: c.id, label: c.label }));
  const dot = !status.connected ? "unknown" : status.status === "ok" ? "ok" : status.status === "never" ? "unknown" : "critical";

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Maison</h1>
        <p className="page-intro">
          Home Assistant tourne sur le NAS ; SYLAS lit ses appareils et ne les pilote que sur ton clic ou une règle que tu as réglée ici.
        </p>
      </div>
      <SettingsStage stage="branchements">
        <Panel
          id="home-assistant"
          title="Home Assistant"
          aside={<StatusDot status={dot} label={status.connected ? (status.enabled ? "Branché" : "Coupé") : "Non branché"} />}
          span={12}
        >
          <div className="stack">
            {status.connected && (
              <p className="tiny soft">
                {status.baseUrl}
                {status.version ? ` · version ${status.version}` : ""}
                {status.lastSuccessAt ? ` · lu ${formatAgo(status.lastSuccessAt)}` : " · pas encore relu par le worker"}
                {status.lastError ? ` · ${status.lastError}` : ""}
              </p>
            )}
            <HomeAssistantForm connected={status.connected} baseUrl={status.baseUrl} publicUrl={status.publicUrl} />
            {status.connected && <HomeAssistantDisconnect />}
            <p className="tiny soft">
              Installer Home Assistant (profil « maison ») et créer le jeton : runbook « Installer Home Assistant ». Les serrures,
              l&apos;alarme et les portes motorisées ne se pilotent jamais depuis SYLAS.
            </p>
          </div>
        </Panel>
      </SettingsStage>
      <SettingsStage stage="comportement">
        <Panel id="regles" title="Soirée et absence" span={12}>
          {scenes.length === 0 && (
            <p className="tiny soft" style={{ marginBottom: 8 }}>
              Aucune scène connue : branche Home Assistant et crée tes scènes (« Soirée film », « Absence »…) dans Home Assistant.
            </p>
          )}
          <HomeRuleSettings
            scenes={scenes.map((s) => ({ id: s.entityId, label: s.name }))}
            mailboxes={mailboxes}
            settings={{
              movieScene: settings.movieScene,
              movieEndScene: settings.movieEndScene,
              awayScene: settings.awayScene,
              backScene: settings.backScene,
              awayMailboxes: settings.awayMailboxes,
              awayMessage: settings.awayMessage ?? DEFAULT_AWAY_MESSAGE,
            }}
          />
          <p className="tiny soft" style={{ marginTop: 8 }}>
            Les règles se coupent dans <Link href="/automatisations">Automatisations</Link>. Une boîte branchée avant décembre 2026 doit
            être rebranchée une fois (Réglages › Mails) pour autoriser la réponse automatique.
          </p>
        </Panel>
      </SettingsStage>
    </div>
  );
}
