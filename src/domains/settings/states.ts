import { getAiSettings } from "../../ai/settings";
import { agentsPaused } from "../../lib/agents";
import { listContexts } from "../../lib/contexts/contexts";
import type { Queryable } from "../../lib/db";
import { listModules } from "../../lib/modules/settings";
import type { SettingState } from "../../lib/settings/registry";
import { listAgents } from "../agents/agents";
import { monthBudget } from "../budget/budget";
import { listShareLinks } from "../inventory/public-wishlist";
import { listInvitations, listMembers } from "../members/members";
import { listCaptureTokens } from "../tasks/capture";
import { listCategories } from "../tasks/categories";

/**
 * L'état des pages de réglage qui ne dépendent pas d'un connecteur (01/01/2027, règle 4 des Réglages : « toute ligne
 * dit son état »). Chaque état est une lecture simple d'une fonction qui existe déjà ; aucun n'écrit. Un état qui ne
 * peut pas être lu est simplement absent : l'accueil des Réglages ne tombe jamais pour une ligne.
 */
const euros = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" });
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export function budgetState(totalEur: number, capEur: number): SettingState {
  const label = `${euros.format(totalEur)} sur ${euros.format(capEur)} ce mois`;
  if (capEur <= 0 || totalEur > capEur) return { tone: "critical", label };
  return { tone: totalEur > capEur * 0.8 ? "warning" : "ok", label };
}

export function agentsState(active: number, paused: boolean): SettingState {
  if (paused) return { tone: "warning", label: "Arrêt général" };
  return active === 0
    ? { tone: "unknown", label: "Aucun agent" }
    : { tone: "ok", label: plural(active, "agent branché", "agents branchés") };
}

export function tokensState(active: number, neverUsed: number): SettingState {
  if (active === 0) return { tone: "unknown", label: "Aucun jeton" };
  const label = plural(active, "jeton", "jetons");
  // Un jeton jamais utilisé est un accès ouvert pour rien : on le signale, sans alarme.
  return neverUsed > 0
    ? { tone: "warning", label: `${label} · ${plural(neverUsed, "jamais utilisé", "jamais utilisés")}` }
    : { tone: "ok", label };
}

export function membersState(members: number, pending: number): SettingState {
  if (members === 0 && pending === 0) return { tone: "unknown", label: "Personne" };
  const parts = [plural(members, "proche", "proches")];
  if (pending > 0) parts.push(plural(pending, "invitation en attente", "invitations en attente"));
  return { tone: "ok", label: parts.join(" · ") };
}

export function linksState(active: number): SettingState {
  return active === 0 ? { tone: "unknown", label: "Aucun lien" } : { tone: "ok", label: plural(active, "lien actif", "liens actifs") };
}

type Reader = () => Promise<SettingState>;

/** Les états, par adresse de page. Les lectures partent ensemble ; celle qui échoue ne rend rien. */
export async function settingStates(db: Queryable): Promise<Record<string, SettingState>> {
  const readers: Record<string, Reader> = {
    "/reglages/budget": async () => {
      const budget = await monthBudget(db);
      return budgetState(budget.totalEur, budget.settings.monthlyCapEur);
    },
    "/reglages/ia": async () => {
      const settings = await getAiSettings(db);
      return settings.keySource ? { tone: "ok", label: "Clé en place" } : { tone: "warning", label: "Pas de clé" };
    },
    "/reglages/agents": async () => {
      const [agents, paused] = await Promise.all([listAgents(db), agentsPaused(db)]);
      return agentsState(agents.filter((a) => !a.revokedAt && !a.expired).length, paused);
    },
    "/reglages/raccourcis": async () => {
      const tokens = (await listCaptureTokens(db)).filter((t) => !t.revokedAt);
      return tokensState(tokens.length, tokens.filter((t) => !t.lastUsedAt).length);
    },
    "/reglages/proches": async () => {
      const [members, invitations] = await Promise.all([listMembers(db), listInvitations(db)]);
      return membersState(members.length, invitations.filter((i) => i.status === "pending").length);
    },
    "/inventaire/wishlist": async () => linksState((await listShareLinks(db)).filter((l) => !l.revokedAt).length),
    "/reglages/contextes": async () => ({ tone: "ok", label: plural((await listContexts(db)).length, "contexte", "contextes") }),
    "/reglages/taches": async () => ({ tone: "ok", label: plural((await listCategories(db)).length, "catégorie", "catégories") }),
    "/reglages/modules": async () => {
      const modules = await listModules(db);
      return { tone: "ok", label: `${modules.filter((m) => m.enabled).length} sur ${modules.length} allumés` };
    },
  };
  const entries = await Promise.all(
    Object.entries(readers).map(async ([href, read]) => {
      try {
        return [href, await read()] as const;
      } catch {
        return null;
      }
    }),
  );
  return Object.fromEntries(entries.filter((entry) => entry !== null));
}
