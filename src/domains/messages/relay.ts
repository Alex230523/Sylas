import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { platforms, type Platform } from "./share-format";

/**
 * L'indicateur de la relève du Mac (agent Beeper), lu dans SYLAS plutôt que par une extension
 * Chrome : il s'affiche aussi sur l'iPhone et dans Safari, et ne demande aucune installation.
 *
 * Deux sources, de la plus sûre à la plus détaillée :
 * - l'heure de dernière utilisation du jeton Messages, que tout agent met à jour à chaque passage
 *   (il vérifie son jeton avant de relever) : elle marche aussi avec l'agent installé le 18/12 ;
 * - le bilan que l'agent 2.x envoie après chaque passage : un état par compte, choisi dans une
 *   liste fermée. Aucun texte libre ne vient du Mac, donc rien de ce qu'un message contient ne
 *   peut s'afficher ici.
 */
export const RELAY_STATES = ["ok", "catching_up", "disconnected", "beeper_error", "sylas_error", "error"] as const;
export type RelayState = (typeof RELAY_STATES)[number];

export const relayReportInput = z.strictObject({
  status: z.strictObject({
    version: z.string().regex(/^[0-9]{1,3}[.][0-9]{1,3}$/),
    accounts: z
      .array(
        z.strictObject({
          platform: z.enum(platforms),
          state: z.enum(RELAY_STATES),
          checked: z.iso.datetime(),
          added: z.number().int().min(0).max(10000),
          // MSG9 : l'agent ne le déclare que pour un compte où il a lui-même testé l'envoi. Absent : pas d'envoi.
          send: z.boolean().optional(),
          // 18B : cet agent sait aussi envoyer une photo ou un fichier (2.3). Absent : texte seul.
          files: z.boolean().optional(),
        }),
      )
      .max(10),
  }),
});
export type RelayReport = z.infer<typeof relayReportInput>["status"];

export async function reportRelay(db: Queryable, tokenId: string, input: z.infer<typeof relayReportInput>, actor: Actor) {
  const { version, accounts } = input.status;
  return withTransaction(db, async (client) => {
    const before = await client.query<{ accounts: RelayReport["accounts"] }>(
      "SELECT accounts FROM message_relay_reports WHERE token_id=$1 FOR UPDATE",
      [tokenId],
    );
    await client.query(
      `INSERT INTO message_relay_reports(token_id, reported_at, agent_version, accounts) VALUES($1, now(), $2, $3)
       ON CONFLICT (token_id) DO UPDATE SET reported_at=now(), agent_version=EXCLUDED.agent_version, accounts=EXCLUDED.accounts`,
      [tokenId, version, JSON.stringify(accounts)],
    );
    // Un bilan toutes les deux minutes : on ne trace que les changements d'état, pas chaque passage
    // (le journal d'événements ne s'efface pas).
    const summary = (rows: RelayReport["accounts"]) => rows.map((a) => `${a.platform}:${a.state}`).join(",");
    const changed = !before.rows[0] || summary(before.rows[0].accounts) !== summary(accounts);
    if (changed) {
      await emitEvent(client, {
        type: "messages.relay_changed",
        actor,
        payload: { accounts: accounts.length, ok: accounts.filter((a) => a.state === "ok").length },
      });
    }
    return { saved: true };
  });
}

/** Au-delà, l'agent a manqué au moins deux passages (un toutes les deux minutes). */
export const RELAY_FRESH_MS = 6 * 60_000;
/** Au-delà, la relève est considérée comme arrêtée (Mac en veille, éteint, Beeper fermé…). */
export const RELAY_STALE_MS = 60 * 60_000;

export type RelayOverview = {
  /** `never` : aucun jeton Messages n'a encore servi. */
  state: "fresh" | "late" | "stopped" | "never";
  lastSeen: Date | null;
  /** Jetons Messages encore actifs. Plus d'un : l'ancien n'a sans doute pas été révoqué. */
  activeTokens: { label: string; hint: string; created_at: Date; last_used_at: Date | null }[];
  report: { reported_at: Date; version: string; accounts: RelayReport["accounts"] } | null;
  /** Dernier message reçu par la relève, par réseau (heure de réception côté Beeper). */
  lastReceived: Partial<Record<Platform, Date>>;
};

export function relayState(lastSeen: Date | null, now: Date): RelayOverview["state"] {
  if (!lastSeen) return "never";
  const age = now.getTime() - lastSeen.getTime();
  if (age <= RELAY_FRESH_MS) return "fresh";
  return age <= RELAY_STALE_MS ? "late" : "stopped";
}

export async function relayOverview(db: Queryable, now = new Date()): Promise<RelayOverview> {
  // L'une après l'autre : appelée aussi dans une transaction (envoi d'une réponse), qui n'a qu'une connexion.
  const tokens = await db.query<{ label: string; hint: string; created_at: Date; last_used_at: Date | null }>(
    `SELECT label, token_hint AS hint, created_at, last_used_at FROM capture_tokens
       WHERE scope='messages' AND revoked_at IS NULL ORDER BY created_at`,
  );
  const report = await db.query<{ reported_at: Date; version: string; accounts: RelayReport["accounts"] }>(
    `SELECT r.reported_at, r.agent_version AS version, r.accounts FROM message_relay_reports r
       JOIN capture_tokens t ON t.id=r.token_id AND t.revoked_at IS NULL
       ORDER BY r.reported_at DESC LIMIT 1`,
  );
  const received = await db.query<{ platform: Platform; at: Date }>(
    `SELECT platform, max(received_at) AS at FROM shared_messages WHERE from_bridge GROUP BY platform`,
  );
  const seen = tokens.rows.map((t) => t.last_used_at).filter((d): d is Date => d !== null);
  const lastSeen = seen.length ? new Date(Math.max(...seen.map((d) => d.getTime()))) : null;
  return {
    state: relayState(lastSeen, now),
    lastSeen,
    activeTokens: tokens.rows,
    report: report.rows[0] ?? null,
    lastReceived: Object.fromEntries(received.rows.map((r) => [r.platform, r.at])),
  };
}

/**
 * « Demander un rattrapage » (31/12/2026). La relève avance seule à partir de son curseur ; si Alex voit un
 * trou (Beeper a livré des messages en retard, derrière le curseur), il lui demande de relire les dernières
 * heures. SYLAS ne peut pas aller chercher sur le Mac : la demande attend le passage suivant de la relève,
 * qui la reçoit en réponse à sa vérification et recule son curseur. Il faut la relève 2.4 au moins.
 */
export const CATCHUP_HOURS = [24, 72] as const;
export const CATCHUP_MIN_VERSION = "2.4";

export const catchupInput = z.strictObject({ hours: z.union([z.literal(24), z.literal(72)]) });

export type RelayCatchup = { requestedAt: Date; hours: number; deliveredAt: Date | null };

/** Vrai si la relève qui a envoyé son dernier bilan sait recevoir une demande de rattrapage. */
export function relaySupportsCatchup(version: string | null | undefined): boolean {
  if (!version) return false;
  const [major = 0, minor = 0] = version.split(".").map(Number);
  const [needMajor = 0, needMinor = 0] = CATCHUP_MIN_VERSION.split(".").map(Number);
  return major > needMajor || (major === needMajor && minor >= needMinor);
}

export async function readCatchup(db: Queryable): Promise<RelayCatchup | null> {
  const row = (
    await db.query<{ requested_at: Date; hours: number; delivered_at: Date | null }>(
      `SELECT requested_at, hours, delivered_at FROM message_relay_catchup`,
    )
  ).rows[0];
  return row ? { requestedAt: row.requested_at, hours: row.hours, deliveredAt: row.delivered_at } : null;
}

/** Dépose la demande (elle remplace la précédente). Refusée si la relève est trop ancienne pour la comprendre. */
export async function requestCatchup(db: Queryable, input: z.input<typeof catchupInput>, actor: Actor): Promise<RelayCatchup> {
  const { hours } = catchupInput.parse(input);
  return withTransaction(db, async (client) => {
    const overview = await relayOverview(client);
    if (!relaySupportsCatchup(overview.report?.version))
      throw new AppError("CONFLICT", "la relève du Mac est trop ancienne : mets-la à jour avec « agent.py update », puis redemande");
    const row = await client.query<{ requested_at: Date }>(
      `INSERT INTO message_relay_catchup (id, requested_at, hours, delivered_at) VALUES (true, now(), $1, NULL)
       ON CONFLICT (id) DO UPDATE SET requested_at = now(), hours = EXCLUDED.hours, delivered_at = NULL
       RETURNING requested_at`,
      [hours],
    );
    await audit(client, { actor, action: "messages.catchup_requested", details: { hours } });
    await emitEvent(client, { type: "messages.catchup_requested", actor, payload: { hours } });
    return { requestedAt: row.rows[0]!.requested_at, hours, deliveredAt: null };
  });
}

/** La relève passe : la demande en attente lui est remise une seule fois. Rend les heures à relire, ou null. */
export async function takeCatchup(db: Queryable): Promise<number | null> {
  const row = await db.query<{ hours: number }>(
    `UPDATE message_relay_catchup SET delivered_at = now() WHERE delivered_at IS NULL RETURNING hours`,
  );
  return row.rows[0]?.hours ?? null;
}
