/**
 * Contrat Streameo, version 1.0 — ce que Streameo (la plateforme vidéo
 * d'Alex) envoie à SYLAS pour la reprise de lecture, l'historique, les
 * trophées et la « soirée Streameo » (lumières de Home Assistant).
 *
 * SOURCE DE VÉRITÉ : ce fichier (schémas Zod). Il est COPIÉ tel quel dans
 * Streameo (en tête : « copie de packages/contrat-sylas/streameo.ts vX.Y — ne
 * pas modifier ici ») ; la spécification lisible est dans STREAMEO.md.
 *
 * Différence avec le contrat SYLAS du méga hub (contrat.ts) : ici, c'est
 * Streameo qui ENVOIE, parce que la soirée doit réagir à la seconde où le film
 * démarre. Streameo tourne sur le NAS (ou le tailnet) : rien ne vient d'Internet.
 *
 * - une seule route : `POST <SYLAS>/api/capture/streameo` ;
 * - `Authorization: Bearer sylas_cap_…` : un jeton de portée « streameo » créé
 *   dans SYLAS (Réglages › Raccourcis et jetons), qui ne permet QUE d'envoyer
 *   ces événements, jamais de lire quoi que ce soit ;
 * - au plus 100 événements par envoi, 256 Ko, 120 envois par minute ;
 * - chaque événement a un identifiant unique : renvoyer un lot (coupure,
 *   délai dépassé) ne crée aucun doublon ;
 * - instants en ISO 8601 avec fuseau, durées en secondes ;
 * - une version 1.x n'ajoute que des champs facultatifs.
 *
 * Dépendance unique : zod (version 4).
 */
import { z } from "zod";

export const STREAMEO_CONTRACT_VERSION = "1.0";
export const STREAMEO_PATH = "/api/capture/streameo";
export const STREAMEO_MAX_EVENTS = 100;
export const STREAMEO_MAX_BYTES = 256 * 1024;

/**
 * - `started` : la lecture commence ou reprend ;
 * - `progress` : position pendant la lecture (une fois par minute suffit) ;
 * - `paused`, `stopped` : pause, ou lecteur fermé avant la fin ;
 * - `finished` : la vidéo est allée au bout (générique compris ou non : à Streameo d'en juger).
 */
export const PLAYBACK_TYPES = ["started", "progress", "paused", "stopped", "finished"] as const;
export const MEDIA_KINDS = ["movie", "episode", "video"] as const;

const text = (max: number) => z.string().trim().min(1).max(max);

export const streameoProfileSchema = z.object({
  /** Identifiant stable du profil dans Streameo. */
  id: text(100),
  /** Prénom ou nom du profil, tel qu'affiché dans Streameo. */
  name: text(100),
});

export const streameoMediaSchema = z.object({
  /** Identifiant stable de la vidéo dans Streameo (un épisode a le sien). */
  id: text(200),
  kind: z.enum(MEDIA_KINDS),
  title: text(300),
  /** Épisode : la série, la saison et le numéro. */
  seriesTitle: text(300).nullish(),
  season: z.number().int().min(0).max(1000).nullish(),
  episode: z.number().int().min(0).max(10000).nullish(),
  year: z.number().int().min(1880).max(2100).nullish(),
  durationSeconds: z.number().int().min(1).max(172_800).nullish(),
  /** Adresse de la vidéo dans Streameo (lien « Reprendre » de SYLAS), http(s) seulement. */
  url: z
    .url()
    .max(1000)
    .refine((u) => /^https?:\/\//i.test(u), "adresse http(s) attendue")
    .nullish(),
});

export const playbackEventSchema = z.object({
  /** Identifiant unique de l'événement (UUID conseillé) : la clé d'idempotence. */
  id: text(100),
  type: z.enum(PLAYBACK_TYPES),
  /** Quand c'est arrivé (pas quand c'est envoyé). */
  at: z.iso.datetime({ offset: true }),
  profile: streameoProfileSchema,
  media: streameoMediaSchema,
  positionSeconds: z.number().int().min(0).max(172_800).default(0),
});

export const playbackBatchSchema = z.object({
  events: z.array(playbackEventSchema).min(1).max(STREAMEO_MAX_EVENTS),
});

/** Réponse de SYLAS : combien d'événements reçus, combien déjà connus (renvoi). */
export const playbackReceiptSchema = z.object({
  ok: z.literal(true),
  accepted: z.number().int().min(0),
  duplicates: z.number().int().min(0),
});

export type PlaybackEvent = z.infer<typeof playbackEventSchema>;
export type PlaybackBatch = z.infer<typeof playbackBatchSchema>;
export type PlaybackReceipt = z.infer<typeof playbackReceiptSchema>;
