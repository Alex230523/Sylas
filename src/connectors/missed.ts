import type { Actor } from "../lib/audit/audit";
import { audit } from "../lib/audit/audit";
import { withTransaction, type Queryable } from "../lib/db";
import { relayOverview, type RelayOverview } from "../domains/messages/relay";
import { listReceipts } from "../domains/sport/apple-health";
import { listConnectors, type ConnectorRow } from "./store";

/**
 * « Ce qui n'est pas passé » (29/12/2026, demande d'Alex : « Comment faire si certaines automatisations
 * échouent et je veux quand même envoyer les données ? ») : tout ce qui devait arriver et n'est pas arrivé,
 * au même endroit, avec le geste qui le rattrape.
 *
 * Trois familles, parce que le geste n'est pas le même :
 * - un connecteur que SYLAS va chercher (banques, mails, agenda…) : « Relancer » dépose une demande, le worker
 *   la traite dans la minute et reprend à son curseur — rien n'est doublé, rien n'est sauté ;
 * - la relève des messages du Mac : c'est le Mac qui envoie. Elle rattrape seule dès qu'elle repasse ;
 *   arrêtée, elle demande un geste sur le Mac ;
 * - Apple Santé : c'est l'iPhone qui envoie. SYLAS ne peut pas aller chercher : il montre le geste.
 */

/** Sans envoi d'Apple Santé depuis ce délai, il manque au moins une nuit. */
export const HEALTH_LATE_MS = 36 * 3_600_000;

export type MissedItem = {
  id: string;
  family: "connector" | "relay" | "health";
  label: string;
  tone: "critical" | "warning";
  /** Ce qui s'est passé, en une phrase ; jamais un contenu (le message d'erreur d'un connecteur est déjà nettoyé). */
  detail: string;
  /** Dernière fois que tout allait bien. */
  since: Date | null;
  /** `sync` : relançable d'ici ; `reauth` : à réautoriser ; `mac` et `iphone` : un geste ailleurs. */
  action: "sync" | "reauth" | "mac" | "iphone";
  connectorId?: string;
  /** Une relance est déjà demandée : le worker s'en charge. */
  pending?: boolean;
};

const BROKEN_ACCOUNT = new Set(["disconnected", "beeper_error", "sylas_error"]);

/** Pur : la liste, du plus grave au moins grave. */
export function missedFrom(
  input: { connectors: readonly ConnectorRow[]; relay: RelayOverview | null; lastReceipt: Date | null },
  now = new Date(),
): MissedItem[] {
  const items: MissedItem[] = [];
  for (const c of input.connectors) {
    if (!c.enabled) continue;
    if (c.status === "needs_auth") {
      items.push({
        id: `connecteur-${c.id}`,
        family: "connector",
        label: c.label,
        tone: "critical",
        detail: "L'accès a expiré ou a été retiré : il faut le réautoriser.",
        since: c.last_success_at,
        action: "reauth",
        connectorId: c.id,
      });
    } else if (c.status === "error") {
      items.push({
        id: `connecteur-${c.id}`,
        family: "connector",
        label: c.label,
        tone: c.consecutive_failures >= 3 ? "critical" : "warning",
        detail: c.last_error ?? "La dernière synchronisation a échoué.",
        since: c.last_success_at,
        action: "sync",
        connectorId: c.id,
        pending: c.sync_requested_at !== null,
      });
    }
  }
  const relay = input.relay;
  if (relay && (relay.state === "late" || relay.state === "stopped")) {
    items.push({
      id: "releve-mac",
      family: "relay",
      label: "Messages du Mac",
      tone: relay.state === "stopped" ? "critical" : "warning",
      detail:
        relay.state === "stopped"
          ? "La relève du Mac est arrêtée (Mac en veille ou éteint, Beeper fermé)."
          : "La relève du Mac est en retard : elle rattrape seule à son prochain passage.",
      since: relay.lastSeen,
      action: "mac",
    });
  } else if (relay?.report) {
    const broken = relay.report.accounts.filter((a) => BROKEN_ACCOUNT.has(a.state));
    if (broken.length) {
      items.push({
        id: "releve-mac",
        family: "relay",
        label: "Messages du Mac",
        tone: "warning",
        detail: `${broken.length} compte${broken.length > 1 ? "s" : ""} ne passe${broken.length > 1 ? "nt" : ""} plus par la relève (déconnecté dans Beeper, ou refusé).`,
        since: relay.lastSeen,
        action: "mac",
      });
    }
  }
  if (input.lastReceipt && now.getTime() - input.lastReceipt.getTime() > HEALTH_LATE_MS) {
    items.push({
      id: "apple-sante",
      family: "health",
      label: "Apple Santé",
      tone: "warning",
      detail: "Plus rien reçu de l'iPhone : il manque le sommeil, les pas et les séances depuis le dernier envoi.",
      since: input.lastReceipt,
      action: "iphone",
    });
  }
  const rank = { critical: 0, warning: 1 } as const;
  return items.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

export async function listMissed(
  db: Queryable,
  options: { messages?: boolean; sport?: boolean } = {},
  now = new Date(),
): Promise<MissedItem[]> {
  const connectors = await listConnectors(db);
  const relay = options.messages === false ? null : await relayOverview(db, now);
  const receipt = options.sport === false ? null : ((await listReceipts(db, 1))[0]?.receivedAt ?? null);
  return missedFrom({ connectors, relay, lastReceipt: receipt }, now);
}

/** « Tout relancer » : une demande pour chaque connecteur en échec. Rend ceux qui ont été demandés. */
export async function requestFailedSyncs(db: Queryable, actor: Actor): Promise<string[]> {
  return withTransaction(db, async (client) => {
    const rows = await client.query<{ id: string }>(
      `UPDATE connectors SET sync_requested_at = now() WHERE enabled AND status = 'error' RETURNING id`,
    );
    for (const { id } of rows.rows) await audit(client, { actor, action: "connectors.sync_requested", target: id });
    return rows.rows.map((r) => r.id);
  });
}
