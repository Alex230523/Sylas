import Link from "@/components/link";
import { listActions } from "@/actions/registry";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { AgentsSettings, PauseAgents, type AgentRow } from "@/components/agents/agents-settings";
import { Panel } from "@/components/hud";
import { CLIENT_LABELS, listAgentCalls, listAgentPolicies, listAgents, OPENABLE_MODULES } from "@/domains/agents/agents";
import { agentsPaused } from "@/lib/agents";
import { isRecentAuth } from "@/lib/auth/owner";
import { publicUrl } from "@/lib/env";
import { MODULES } from "@/lib/modules/registry";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Agents" };

/** Un fichier à télécharger, pas une page : un lien simple, sans le routeur. */
const EXTENSION_URL = "/api/agents/extension";

/**
 * Réglages › Agents (lot 17, ADR 0047 et 0050) : les IA qui travaillent
 * avec SYLAS depuis le Mac (Claude Desktop, Claude Code), ce qu'Alex leur
 * ouvre, leurs règles et leur journal ; l'arrêt général.
 */
export default async function AgentsSettingsPage() {
  const session = await requireOwnerPage();
  const pool = getPool();
  const [agents, paused] = await Promise.all([listAgents(pool), agentsPaused(pool)]);
  const rows: AgentRow[] = await Promise.all(
    agents.map(async (a) => {
      const [overrides, calls] = await Promise.all([listAgentPolicies(pool, a.id), listAgentCalls(pool, a.id, 30)]);
      const rules = listActions()
        .filter((action) => a.modules.includes(action.module) && action.agents !== "forbidden")
        .map((action) => ({
          name: action.name,
          module: action.module,
          summary: action.summary,
          base: action.agents as "autonomous" | "validation",
          override: overrides[action.name] ?? null,
        }));
      return {
        id: a.id,
        name: a.name,
        client: a.client,
        clientLabel: CLIENT_LABELS[a.client],
        hint: a.hint,
        modules: a.modules,
        perMinute: a.perMinute,
        perDay: a.perDay,
        expiresAt: a.expiresAt.toISOString(),
        lastUsedAt: a.lastUsedAt?.toISOString() ?? null,
        revoked: a.revokedAt !== null,
        expired: a.expired,
        rules,
        calls: calls.map((c) => ({ ...c, at: c.at.toISOString() })),
      };
    }),
  );
  const apiUrl = new URL("/api/agents/v1", publicUrl()).href;
  const modules = OPENABLE_MODULES.map((id) => ({ id, label: MODULES.find((m) => m.id === id)?.label ?? id }));
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Agents</h1>
        <p className="page-intro">
          Claude Desktop ou Claude Code, sur ton Mac, travaillent avec SYLAS par Tailscale. Chaque agent a son jeton, ses modules, son débit
          et sa date de fin. Il agit seul, propose dans <Link href="/assistant#propositions">« À valider »</Link>, ou rien, selon la règle
          de chaque action. Santé, journal et finances ne lui sont jamais ouverts.
        </p>
      </div>
      {!isRecentAuth(session.sessionCreatedAt) && (
        <section className="panel" aria-labelledby="confirmer">
          <h2 id="confirmer" className="lbl">
            <span>Confirmer ton identité</span>
          </h2>
          <p className="tiny soft">Créer un agent, changer ses règles ou l&apos;arrêter demande une confirmation de moins de 30 minutes.</p>
          <ReconfirmIdentity />
        </section>
      )}
      <SettingsStage stage="etat">
        <Panel id="arret" title="Arrêt général" span={12}>
          <PauseAgents paused={paused} />
        </Panel>
      </SettingsStage>
      <SettingsStage stage="branchements">
        <Panel id="agents" title={`Agents (${agents.filter((a) => !a.revokedAt).length} actifs)`} span={12}>
          <AgentsSettings agents={rows} modules={modules} apiUrl={apiUrl} />
        </Panel>
        <Panel id="brancher" title="Brancher Claude sur le Mac" span={12}>
          <div className="stack" style={{ gap: 8 }}>
            <p>
              <strong>Claude Desktop</strong> : télécharge{" "}
              <a href={EXTENSION_URL} download="sylas.mcpb">
                l&apos;extension SYLAS
              </a>{" "}
              (l&apos;adresse de SYLAS y est déjà), ouvre-la, puis colle le jeton de l&apos;agent. Claude Desktop le garde dans le
              trousseau.
            </p>
            <p>
              <strong>Claude Code</strong> :{" "}
              <code className="mono">{`claude mcp add --transport http sylas ${apiUrl}/mcp --header "Authorization: Bearer sylas_agt_…"`}</code>
            </p>
            <p className="tiny soft">
              Le Mac doit être sur Tailscale. Dans Claude, demande par exemple « Quelles sont mes tâches de la semaine ? » : l&apos;appel
              apparaît dans le journal de l&apos;agent.
            </p>
          </div>
        </Panel>
      </SettingsStage>
    </div>
  );
}
