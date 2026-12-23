import type { Queryable } from "../../lib/db";
import { relayOverview, type RelayOverview, type RelayState } from "./relay";
import { THREAD_PLATFORMS, type ThreadPlatform, type ThreadSource } from "./threads";

/**
 * Communication V7, étape 09E (MSG9, « Disponibilité des plateformes ») : une ligne par plateforme et par compte, avec
 * ce que SYLAS sait vraiment. Aucun identifiant de compte, jeton, nom ni texte : des états choisis dans une liste
 * fermée, des dates et des nombres. Lecture seule : rien ici ne relance un envoi ni n'efface quoi que ce soit.
 */
export type DiagnosticAction = { kind: "sync" | "reauthorize" | "mac" | "beeper" | "agent"; label: string };
export type DiagnosticRow = {
  key: string;
  platform: ThreadPlatform;
  /** « Compte 2 » quand une plateforme en a plusieurs. */
  account: string | null;
  source: ThreadSource;
  status: "ok" | "warning" | "critical" | "unknown";
  state: string;
  lastSuccess: Date | null;
  /** Minutes au-delà du rythme attendu ; 0 : à l'heure ; null : inconnu. */
  lateMinutes: number | null;
  history: { complete: boolean; since: Date | null };
  threads: number;
  read: string;
  send: string;
  reason: string | null;
  action: DiagnosticAction | null;
  pendingReads: number;
  sendsToCheck: number;
};

const RELAY_EVERY_MIN = 2;
const ACCOUNT_STATE: Record<
  RelayState,
  { status: DiagnosticRow["status"]; state: string; reason: string | null; action: DiagnosticAction | null }
> = {
  ok: { status: "ok", state: "À jour", reason: null, action: null },
  catching_up: { status: "warning", state: "Rattrapage en cours", reason: "L'historique remonte peu à peu.", action: null },
  disconnected: {
    status: "critical",
    state: "Déconnecté",
    reason: "Le compte est déconnecté dans Beeper.",
    action: { kind: "beeper", label: "Reconnecter ce compte dans Beeper, sur le Mac" },
  },
  beeper_error: {
    status: "critical",
    state: "Beeper injoignable",
    reason: "Beeper est fermé, ou son accès a été refusé.",
    action: { kind: "beeper", label: "Ouvrir Beeper sur le Mac et vérifier son accès développeur" },
  },
  sylas_error: {
    status: "critical",
    state: "Dépôt refusé",
    reason: "SYLAS a refusé le dernier dépôt ; la relève garde sa place et réessaie.",
    action: { kind: "agent", label: "Mettre à jour l'agent du Mac s'il est plus ancien que SYLAS" },
  },
  error: { status: "warning", state: "Réponse inattendue", reason: "La relève réessaie toute seule.", action: null },
};

/** L'arrêt du relais l'emporte sur le dernier état connu d'un compte : cet état a vieilli. */
export function relayRow(
  overview: Pick<RelayOverview, "state">,
  account: { state: RelayState; checked: string } | null,
): Pick<DiagnosticRow, "status" | "state" | "reason" | "action"> {
  const mac: DiagnosticAction = { kind: "mac", label: "Réveiller le Mac ; vérifier que Beeper et Tailscale tournent" };
  if (overview.state === "never")
    return { status: "unknown", state: "Jamais relevé", reason: "Aucun passage de la relève du Mac.", action: mac };
  if (overview.state === "stopped")
    return { status: "critical", state: "Relève arrêtée", reason: "Le Mac n'a rien envoyé depuis plus d'une heure.", action: mac };
  if (!account)
    return {
      status: "unknown",
      state: "État inconnu",
      reason: "Le dernier bilan du Mac ne parle pas de ce compte.",
      action: { kind: "agent", label: "Vérifier que ce compte est choisi dans l'agent du Mac" },
    };
  const base = ACCOUNT_STATE[account.state];
  if (overview.state === "late" && base.status === "ok")
    return { status: "warning", state: "En retard", reason: "Le Mac a manqué au moins deux passages.", action: mac };
  return base;
}

type SlackConnector = {
  enabled: boolean;
  status: string;
  last_success_at: Date | null;
  sync_interval_minutes: number;
  sync_requested_at: Date | null;
};

export function slackRow(c: SlackConnector | null): Pick<DiagnosticRow, "status" | "state" | "reason" | "action"> {
  const sync: DiagnosticAction = { kind: "sync", label: "Réessayer" };
  if (!c)
    return {
      status: "unknown",
      state: "Pas branché",
      reason: "Aucun jeton Slack.",
      action: { kind: "reauthorize", label: "Brancher Slack" },
    };
  if (!c.enabled) return { status: "unknown", state: "Coupé", reason: "Le connecteur est coupé dans les réglages.", action: null };
  if (c.status === "needs_auth")
    return {
      status: "critical",
      state: "À réautoriser",
      reason: "Slack a refusé le jeton.",
      action: { kind: "reauthorize", label: "Remplacer le jeton Slack" },
    };
  if (c.status === "error") return { status: "critical", state: "En échec", reason: "Le dernier relevé a échoué.", action: sync };
  if (c.status === "never") return { status: "warning", state: "Premier relevé en attente", reason: null, action: sync };
  return { status: "ok", state: "À jour", reason: null, action: null };
}

const late = (last: Date | null, everyMinutes: number, now: Date) =>
  last ? Math.max(0, Math.round((now.getTime() - last.getTime()) / 60_000) - everyMinutes * 2) : null;

export async function messagesDiagnostic(db: Queryable, now = new Date()): Promise<DiagnosticRow[]> {
  const relay = await relayOverview(db, now);
  const accounts = (
    await db.query<{
      id: string;
      platform: ThreadPlatform;
      source: ThreadSource;
      oldest_seen_at: Date | null;
      complete: boolean;
      last_received_at: Date | null;
      threads: number;
      pending_reads: number;
      sends: number;
    }>(
      `SELECT a.id, a.platform, a.source, a.oldest_seen_at, a.history_complete_at IS NOT NULL AS complete, a.last_received_at,
              (SELECT count(*)::int FROM message_threads t WHERE t.account_id = a.id AND t.excluded_at IS NULL) AS threads,
              (SELECT count(*)::int FROM message_read_marks m JOIN message_threads t ON t.id = m.thread_id
                WHERE t.account_id = a.id AND m.status = 'pending') AS pending_reads,
              (SELECT count(*)::int FROM message_sends s JOIN message_threads t ON t.id = s.thread_id
                WHERE t.account_id = a.id AND s.status IN ('failed', 'uncertain')) AS sends
         FROM message_accounts a ORDER BY a.source, a.platform, a.created_at, a.id`,
    )
  ).rows;
  const slack = (
    await db.query<SlackConnector>(
      "SELECT enabled, status, last_success_at, sync_interval_minutes, sync_requested_at FROM connectors WHERE kind = 'slack' ORDER BY id LIMIT 1",
    )
  ).rows[0];
  const reported = relay.report?.accounts ?? [];
  const rows: DiagnosticRow[] = [];
  for (const platform of THREAD_PLATFORMS) {
    const source: ThreadSource = platform === "Slack" ? "slack" : "beeper";
    const known = accounts.filter((a) => a.platform === platform);
    const reports = reported.filter((r) => r.platform === platform);
    if (!known.length && !reports.length && !(platform === "Slack" && slack)) continue;
    // Le bilan du Mac ne nomme pas les comptes : avec plusieurs comptes, le moins bon état vaut pour tous, et on le dit.
    const worst = [...reports].sort((a, b) => rank(ACCOUNT_STATE[b.state].status) - rank(ACCOUNT_STATE[a.state].status))[0] ?? null;
    const base = source === "slack" ? slackRow(slack ?? null) : relayRow(relay, worst);
    const ambiguous = source === "beeper" && Math.max(known.length, reports.length) > 1 && worst !== null && worst.state !== "ok";
    const checked = reports.map((r) => (r.state === "ok" || r.state === "catching_up" ? Date.parse(r.checked) : 0));
    const lastSuccess =
      source === "slack" ? (slack?.last_success_at ?? null) : checked.some(Boolean) ? new Date(Math.max(...checked)) : null;
    const canSend = reports.some((r) => r.send);
    for (const [i, a] of (known.length ? known : [null]).entries()) {
      const success = lastSuccess ?? a?.last_received_at ?? null;
      rows.push({
        key: a?.id ?? platform,
        platform,
        account: known.length > 1 ? `Compte ${i + 1}` : null,
        source,
        ...base,
        reason: ambiguous ? `${base.reason ?? base.state} Le Mac ne dit pas lequel des comptes est concerné.` : base.reason,
        lastSuccess: success,
        lateMinutes: late(success, source === "slack" ? (slack?.sync_interval_minutes ?? 10) : RELAY_EVERY_MIN, now),
        history: { complete: a?.complete ?? false, since: a?.oldest_seen_at ?? null },
        threads: a?.threads ?? 0,
        read: source === "slack" ? "Lecture seule ; « lu » reste dans SYLAS" : "Lecture ; « lu » reporté par le Mac",
        send:
          source === "slack"
            ? "Non : répondre dans Slack"
            : canSend
              ? "Oui, testé par la relève du Mac"
              : "Pas encore testé : brouillon à copier",
        pendingReads: a?.pending_reads ?? 0,
        sendsToCheck: a?.sends ?? 0,
      });
    }
  }
  return rows;
}

const rank = (s: DiagnosticRow["status"]) => ({ ok: 0, unknown: 1, warning: 2, critical: 3 })[s];
