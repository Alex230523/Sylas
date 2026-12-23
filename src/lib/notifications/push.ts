import { z } from "zod";
// web-push 4 est un module ESM sans export par défaut : imports nommés.
import { sendNotification } from "web-push";
import type { VapidConfig } from "../env";
import type { Queryable } from "../db";
import { pushesHeld } from "../focus";
import { getNotification, PUSHED_LEVELS, type Notification } from "./notifications";

/**
 * Notifications push (Web Push) vers les appareils abonnés : l'iPhone avec
 * SYLAS installé sur l'écran d'accueil (iOS 16.4 et plus), l'ordinateur…
 *
 * Le contenu est chiffré de bout en bout par le protocole Web Push : le
 * service d'Apple ou de Google relaie le message sans pouvoir le lire. On y
 * met quand même le strict minimum (titre court, lien interne), jamais de
 * donnée sensible : l'écran verrouillé de l'iPhone l'affiche.
 */
export const pushSubscriptionSchema = z.object({
  endpoint: z.url().startsWith("https://"),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export type PushPayload = {
  title: string;
  body?: string;
  href?: string;
  tag?: string;
  /** Proposer « Répondre » (là où le système montre des boutons ; pas sur l'iPhone). */ reply?: boolean;
};

/** Envoi d'un message à un abonnement ; remplaçable dans les tests. */
export type PushSender = (subscription: { endpoint: string; p256dh: string; auth: string }, payload: string) => Promise<void>;

/** Erreur d'envoi : `gone` = l'abonnement n'existe plus (appareil désabonné). */
export class PushError extends Error {
  constructor(
    message: string,
    readonly gone: boolean,
  ) {
    super(message);
  }
}

/** Options d'envoi : un message garde son sens une journée, et réveille l'appareil. Exportées pour le test du chiffrement. */
export const WEB_PUSH_OPTIONS = { TTL: 60 * 60 * 24, urgency: "high" } as const;

export function webPushSender(config: VapidConfig): PushSender {
  return async (subscription, payload) => {
    try {
      await sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, payload, {
        ...WEB_PUSH_OPTIONS,
        vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
      });
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      throw new PushError(`envoi refusé (HTTP ${status ?? "?"})`, status === 404 || status === 410);
    }
  };
}

export async function savePushSubscription(
  db: Queryable,
  input: PushSubscriptionInput,
  meta: { deviceLabel?: string | null; userAgent?: string | null },
): Promise<void> {
  const data = pushSubscriptionSchema.parse(input);
  await db.query(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth_secret, device_label, user_agent)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE
       SET p256dh = EXCLUDED.p256dh, auth_secret = EXCLUDED.auth_secret,
           device_label = coalesce(EXCLUDED.device_label, push_subscriptions.device_label),
           user_agent = EXCLUDED.user_agent, failure_count = 0`,
    [data.endpoint, data.keys.p256dh, data.keys.auth, meta.deviceLabel ?? null, meta.userAgent?.slice(0, 300) ?? null],
  );
}

export async function deletePushSubscription(db: Queryable, endpoint: string): Promise<boolean> {
  const result = await db.query(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [endpoint]);
  return (result.rowCount ?? 0) > 0;
}

/**
 * Retire un appareil depuis un AUTRE appareil (téléphone perdu ou vendu) :
 * ses notifications ne s'afficheront plus sur son écran verrouillé.
 */
export async function deletePushDevice(db: Queryable, id: string): Promise<boolean> {
  if (!z.uuid().safeParse(id).success) return false;
  const result = await db.query(`DELETE FROM push_subscriptions WHERE id = $1`, [id]);
  return (result.rowCount ?? 0) > 0;
}

export type PushDevice = {
  id: string;
  device_label: string | null;
  user_agent: string | null;
  created_at: Date;
  last_success_at: Date | null;
  failure_count: number;
};

export async function listPushDevices(db: Queryable): Promise<PushDevice[]> {
  const result = await db.query<PushDevice>(
    `SELECT id, device_label, user_agent, created_at, last_success_at, failure_count
       FROM push_subscriptions ORDER BY created_at`,
  );
  return result.rows;
}

/** Nombre d'échecs d'affilée après lequel un appareil est oublié. */
export const MAX_PUSH_FAILURES = 10;

/**
 * Envoie un message à tous les appareils. Un abonnement disparu (HTTP 404/410)
 * est supprimé ; après MAX_PUSH_FAILURES échecs d'affilée, il l'est aussi.
 */
export async function sendPushToAll(db: Queryable, payload: PushPayload, send: PushSender): Promise<{ sent: number; failed: number }> {
  const subscriptions = (
    await db.query<{ id: string; endpoint: string; p256dh: string; auth_secret: string }>(
      `SELECT id, endpoint, p256dh, auth_secret FROM push_subscriptions`,
    )
  ).rows;
  const body = JSON.stringify(payload);
  let sent = 0;
  let failed = 0;
  for (const s of subscriptions) {
    try {
      await send({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth_secret }, body);
      await db.query(`UPDATE push_subscriptions SET last_success_at = now(), failure_count = 0 WHERE id = $1`, [s.id]);
      sent++;
    } catch (error) {
      failed++;
      if (error instanceof PushError && error.gone) {
        await db.query(`DELETE FROM push_subscriptions WHERE id = $1`, [s.id]);
      } else {
        // Deux requêtes distinctes : dans une seule (CTE UPDATE + DELETE), PostgreSQL
        // ignorerait la suppression d'une ligne déjà modifiée par la même instruction.
        const bumped = await db.query<{ failure_count: number }>(
          `UPDATE push_subscriptions SET failure_count = failure_count + 1 WHERE id = $1 RETURNING failure_count`,
          [s.id],
        );
        if ((bumped.rows[0]?.failure_count ?? 0) >= MAX_PUSH_FAILURES) {
          await db.query(`DELETE FROM push_subscriptions WHERE id = $1`, [s.id]);
        }
      }
    }
  }
  return { sent, failed };
}

/** Contenu poussé pour une notification : titre et lien, sans le détail. */
export function pushPayloadFor(notification: Notification): PushPayload {
  return {
    title: notification.level === "critical" ? `⚠ ${notification.title}` : notification.title,
    body: notification.body ? notification.body.slice(0, 140) : undefined,
    href: notification.href ?? "/",
    tag: notification.id,
  };
}

/**
 * Pousse une notification si son niveau le justifie et si elle ne l'a pas
 * déjà été (idempotent : le journal peut être relu après une panne).
 */
export async function pushNotificationIfNeeded(
  db: Queryable,
  notificationId: string,
  send: PushSender | null,
  /** Contenu propre à un module, calculé à l'envoi et jamais enregistré (alertes de Messages) ; null : le contenu ordinaire. */
  contentFor?: (db: Queryable, notification: Notification) => Promise<PushPayload | null>,
): Promise<boolean> {
  const notification = await getNotification(db, notificationId);
  if (!notification || notification.pushed_at || !send) return false;
  // warning et critical partent toujours ; une notification « info » seulement si elle le demande (briefing…).
  if (!PUSHED_LEVELS.has(notification.level) && !notification.push) return false;
  // Plan unique 24 : pendant une séance de concentration, seule une alerte critique sonne ; le reste
  // est retenu, puis annoncé d'un seul message à la fin (`releaseHeldPushes`).
  if (notification.level !== "critical" && (await pushesHeld(db))) {
    await db.query(`UPDATE notifications SET push_held_at = now() WHERE id = $1 AND push_held_at IS NULL`, [notificationId]);
    return false;
  }
  const payload = (await contentFor?.(db, notification)) ?? pushPayloadFor(notification);
  await sendPushToAll(db, payload, send);
  await db.query(`UPDATE notifications SET pushed_at = now() WHERE id = $1`, [notificationId]);
  return true;
}

/**
 * Fin de séance (plan unique 24) : les notifications retenues pendant la concentration partent en
 * un seul message, sans leur titre (l'écran verrouillé l'afficherait), avec le lien vers la liste d'Aujourd'hui.
 * Celles déjà lues dans SYLAS ne sonnent pas. Idempotent : une notification n'est annoncée qu'une fois.
 */
export async function releaseHeldPushes(db: Queryable, send: PushSender | null): Promise<number> {
  if (!send || (await pushesHeld(db))) return 0;
  const released = await db.query<{ unread: boolean }>(
    `UPDATE notifications SET pushed_at = now()
      WHERE push_held_at IS NOT NULL AND pushed_at IS NULL
      RETURNING read_at IS NULL AS unread`,
  );
  const count = released.rows.filter((r) => r.unread).length;
  if (!count) return 0;
  await sendPushToAll(
    db,
    {
      title: "Pendant ta concentration",
      body: count > 1 ? `${count} notifications t'attendent dans SYLAS.` : "Une notification t'attend dans SYLAS.",
      href: "/#notifications",
      tag: "concentration",
    },
    send,
  );
  return count;
}
