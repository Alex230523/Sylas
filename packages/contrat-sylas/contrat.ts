/**
 * Contrat SYLAS, version 1.0 — la petite API standard qu'une application
 * d'Alex (Powerchair Manager, Prêt, Volte…) expose pour rejoindre le méga hub.
 *
 * SOURCE DE VÉRITÉ : ce fichier (schémas Zod). Il est COPIÉ tel quel dans
 * chaque application (en tête : « copie de packages/contrat-sylas/contrat.ts
 * vX.Y — ne pas modifier ici ») ; la spécification lisible est dans README.md.
 *
 * Règles du contrat :
 * - SYLAS va chercher, l'application ne pousse rien ;
 * - toutes les routes sont sous <base>/api/sylas/v1, en HTTPS, protégées par
 *   `Authorization: Bearer <clé>` : une clé propre à SYLAS, créée dans
 *   l'application, qui n'en garde que l'empreinte SHA-256 ;
 * - noms de champs en anglais, dates ISO 8601 (UTC), dates de calendrier AAAA-MM-JJ ;
 * - une version 1.x n'ajoute que des champs ou des capacités facultatifs :
 *   un client 1.0 ignore ce qu'il ne connaît pas.
 *
 * Dépendance unique : zod (version 4).
 */
import { z } from "zod";

export const CONTRACT_VERSION = "1.0";

/** Chemins, relatifs à <base>/api/sylas/v1. */
export const CONTRACT_PATHS = {
  info: "/info",
  tasks: "/tasks",
  requests: "/requests",
  metrics: "/metrics",
  closeTask: (taskId: string) => `/tasks/${encodeURIComponent(taskId)}/close`,
} as const;

export const CAPABILITIES = ["tasks", "requests", "metrics", "close_task"] as const;
export type Capability = (typeof CAPABILITIES)[number];

export const TASK_STATUSES = ["open", "in_progress", "waiting", "done", "cancelled"] as const;
export const REQUEST_STATUSES = ["new", "open", "waiting", "closed"] as const;
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;

/** Clé d'accès de SYLAS : « sylas_app_ » + 32 octets aléatoires en base64url. */
export const API_KEY_PATTERN = /^sylas_app_[A-Za-z0-9_-]{43}$/;

const id = z.string().min(1).max(200);
const httpUrl = z.url().refine((v) => /^https?:\/\//.test(v), "adresse http(s) attendue");

/** GET /info — présentation de l'application et de ce qu'elle sait faire. */
export const infoSchema = z.object({
  contract: z.string().regex(/^1\.\d+$/, "version 1.x du contrat attendue"),
  app: z.object({
    // Identifiant court et stable (powerchair-manager, pret, volte…).
    id: z
      .string()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      .max(60),
    name: z.string().min(1).max(80),
    version: z.string().max(40).nullable().optional(),
    // Adresse de l'application pour Alex (« ouvrir dans l'app »).
    url: httpUrl,
  }),
  capabilities: z.array(z.enum(CAPABILITIES)),
});
export type Info = z.infer<typeof infoSchema>;

/** Une tâche du hub de gestion de l'application. */
export const taskSchema = z.object({
  id,
  title: z.string().min(1).max(500),
  status: z.enum(TASK_STATUSES),
  priority: z.enum(PRIORITIES),
  dueOn: z.iso.date().nullable(),
  url: httpUrl.nullable(),
  assignee: z.string().max(200).nullable(),
  // Regroupement côté application : club, client, équipe…
  group: z.string().max(200).nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type Task = z.infer<typeof taskSchema>;

/** Une demande d'un utilisateur de l'application (support, accès, bug…). */
export const requestSchema = z.object({
  id,
  subject: z.string().min(1).max(500),
  status: z.enum(REQUEST_STATUSES),
  priority: z.enum(PRIORITIES),
  requester: z.object({ name: z.string().max(200).nullable(), email: z.string().max(320).nullable() }),
  summary: z.string().max(2000).nullable(),
  receivedAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  url: httpUrl.nullable(),
});
export type Request = z.infer<typeof requestSchema>;

/**
 * Page d'une liste (GET /tasks, GET /requests). Paramètres de requête :
 * - `updatedSince` (ISO 8601) : seulement ce qui a changé depuis ; sans lui,
 *   tout ce qui est ouvert, plus ce qui a été fermé dans les 30 derniers jours ;
 * - `cursor` : la valeur `nextCursor` de la page précédente ;
 * - `limit` : 1 à 500 (100 par défaut).
 */
export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item).max(500), nextCursor: z.string().min(1).max(500).nullable() });
}
export const taskPageSchema = pageSchema(taskSchema);
export const requestPageSchema = pageSchema(requestSchema);

/** GET /metrics — indicateurs de l'application. */
export const metricSchema = z.object({
  key: z.string().regex(/^[a-z0-9_.-]{1,60}$/),
  label: z.string().min(1).max(120),
  value: z.number().finite(),
  unit: z.string().max(20).nullable(),
  // « ce mois-ci », « 30 jours »…
  period: z.string().max(40).nullable(),
  trend: z.enum(["up", "down", "flat"]).nullable(),
});
export const metricsSchema = z.object({ metrics: z.array(metricSchema).max(50), generatedAt: z.iso.datetime({ offset: true }) });
export type Metric = z.infer<typeof metricSchema>;

/**
 * POST /tasks/{id}/close — ferme une tâche, APRÈS validation d'Alex dans SYLAS.
 * `requestId` rend l'appel idempotent : rejoué avec la même valeur, il ne
 * ferme pas deux fois et renvoie la même réponse. Une tâche déjà fermée
 * répond 200 avec son état actuel.
 */
export const closeTaskBodySchema = z.object({ requestId: z.uuid(), note: z.string().max(500).nullable().optional() });
export const closeTaskResponseSchema = z.object({ ok: z.literal(true), task: taskSchema });

/** Toute erreur : { error: { code, message } } avec le statut HTTP adapté (401, 403, 404, 429, 500). */
export const errorSchema = z.object({ error: z.object({ code: z.string().max(60), message: z.string().max(500) }) });
