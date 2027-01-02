import { readFileSync } from "node:fs";
import { z } from "zod";
import { ConfigError } from "./errors";
import { parseKeyring, type Keyring } from "./crypto/field-encryption";

/**
 * Lecture et validation de la configuration (variables d'environnement).
 *
 * Chaque réglage a sa propre fonction : un processus ne valide que ce qu'il
 * utilise (le worker n'a pas besoin du secret d'authentification, la migration
 * n'a besoin que de la base). Une variable manquante lève une `ConfigError` qui
 * dit quoi renseigner, au lieu d'échouer plus loin avec un message obscur.
 *
 * Tout secret peut aussi être lu depuis un fichier : `NOM_FILE=/run/secrets/nom`
 * (convention des secrets Docker, utilisée sur le NAS, voir deploy/compose.yaml).
 * La liste complète des variables est documentée dans `.env.example`.
 */
export type EnvSource = Record<string, string | undefined>;

/** Valeur de `name`, ou contenu du fichier désigné par `name_FILE`. */
export function readSetting(env: EnvSource, name: string): string | undefined {
  const direct = env[name];
  if (direct !== undefined && direct.trim() !== "") return direct.trim();
  const file = env[`${name}_FILE`];
  if (file && file.trim() !== "") {
    try {
      const value = readFileSync(file.trim(), "utf8").trim();
      return value === "" ? undefined : value;
    } catch {
      throw new ConfigError(`${name}_FILE pointe vers un fichier illisible : ${file}`);
    }
  }
  return undefined;
}

function required(env: EnvSource, name: string, hint: string): string {
  const value = readSetting(env, name);
  if (value === undefined) {
    throw new ConfigError(`${name} est requis (${hint}). Voir .env.example.`);
  }
  return value;
}

function integer(env: EnvSource, name: string, fallback: number, min: number, max: number): number {
  const raw = readSetting(env, name);
  if (raw === undefined) return fallback;
  const parsed = z.coerce.number().int().min(min).max(max).safeParse(raw);
  if (!parsed.success) {
    throw new ConfigError(`${name} doit être un entier entre ${min} et ${max} (reçu « ${raw} »).`);
  }
  return parsed.data;
}

/**
 * URL de connexion PostgreSQL. Si `DATABASE_PASSWORD` (ou `_FILE`) est défini,
 * il remplace le mot de passe de l'URL : sur le NAS, l'URL reste dans le fichier
 * compose et seul le mot de passe vit dans un secret.
 */
export function databaseUrl(env: EnvSource = process.env): string {
  const raw = required(env, "DATABASE_URL", "ex. postgresql://sylas:motdepasse@127.0.0.1:5432/sylas");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError("DATABASE_URL n'est pas une URL valide.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new ConfigError("DATABASE_URL doit commencer par postgresql://");
  }
  const password = readSetting(env, "DATABASE_PASSWORD");
  if (password !== undefined) url.password = password;
  return url.toString();
}

/**
 * Adresse publique de SYLAS, sans barre finale : http://localhost:3000 en
 * développement (pas 127.0.0.1 : les passkeys refusent les adresses IP),
 * https://sylas.<tailnet>.ts.net sur le NAS. Elle sert aux
 * cookies, aux passkeys (identifiant de site) et aux liens des notifications.
 */
export function publicUrl(env: EnvSource = process.env): URL {
  const raw = required(env, "SYLAS_URL", "ex. https://sylas.mon-tailnet.ts.net");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError("SYLAS_URL n'est pas une URL valide.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ConfigError("SYLAS_URL doit commencer par https:// (ou http:// en développement).");
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    throw new ConfigError("SYLAS_URL doit être une origine seule, sans chemin (ex. https://sylas.mon-tailnet.ts.net).");
  }
  return new URL(url.origin);
}

/** Secret de signature des sessions (Better Auth). Au moins 32 caractères. */
export function authSecret(env: EnvSource = process.env): string {
  const value = required(env, "BETTER_AUTH_SECRET", "secret aléatoire d'au moins 32 caractères, voir npm run keys:generate");
  if (value.length < 32) throw new ConfigError("BETTER_AUTH_SECRET doit contenir au moins 32 caractères.");
  return value;
}

/**
 * Trousseau de clés de chiffrement des champs sensibles (ADR 0007).
 * Format : `identifiant:clé-base64[,identifiant:clé-base64…]`. La première clé
 * chiffre ; toutes servent à déchiffrer, ce qui permet la rotation.
 */
export function encryptionKeyring(env: EnvSource = process.env): Keyring {
  const spec = required(env, "SYLAS_ENCRYPTION_KEYS", "clé de chiffrement, voir npm run keys:generate");
  try {
    return parseKeyring(spec);
  } catch (error) {
    throw new ConfigError(`SYLAS_ENCRYPTION_KEYS invalide : ${(error as Error).message}`);
  }
}

/**
 * Jeton d'installation : exigé une seule fois, pour créer le compte du
 * propriétaire. Absent = installation impossible depuis le navigateur.
 */
export function setupToken(env: EnvSource = process.env): string | undefined {
  const value = readSetting(env, "SYLAS_SETUP_TOKEN");
  if (value !== undefined && value.length < 24) {
    throw new ConfigError("SYLAS_SETUP_TOKEN doit contenir au moins 24 caractères.");
  }
  return value;
}

export type VapidConfig = { publicKey: string; privateKey: string; subject: string };

/** Clés VAPID des notifications push. `null` = notifications push désactivées. */
export function vapidConfig(env: EnvSource = process.env): VapidConfig | null {
  const publicKey = readSetting(env, "VAPID_PUBLIC_KEY");
  const privateKey = readSetting(env, "VAPID_PRIVATE_KEY");
  const subject = readSetting(env, "VAPID_SUBJECT");
  if (!publicKey && !privateKey && !subject) return null;
  if (!publicKey || !privateKey || !subject) {
    throw new ConfigError("VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY et VAPID_SUBJECT vont ensemble : renseigner les trois ou aucun.");
  }
  if (!/^(mailto:|https:\/\/)/.test(subject)) {
    throw new ConfigError("VAPID_SUBJECT doit commencer par mailto: ou https://");
  }
  return { publicKey, privateKey, subject };
}

/** Durée d'une session sans activité, en heures (« sessions courtes »). */
export function sessionHours(env: EnvSource = process.env): number {
  return integer(env, "SYLAS_SESSION_HOURS", 12, 1, 168);
}

export type HealthThresholds = {
  dataDir: string;
  diskWarningPercent: number;
  diskCriticalPercent: number;
  backupMaxAgeHours: number;
  restoreTestMaxAgeDays: number;
  workerMaxSilenceSeconds: number;
};

/** Seuils de la « santé du système » (sondes du worker, lot 0). */
export function healthThresholds(env: EnvSource = process.env): HealthThresholds {
  const warning = integer(env, "SYLAS_DISK_WARNING_PERCENT", 15, 1, 90);
  const critical = integer(env, "SYLAS_DISK_CRITICAL_PERCENT", 5, 1, 90);
  if (critical >= warning) {
    throw new ConfigError("SYLAS_DISK_CRITICAL_PERCENT doit être inférieur à SYLAS_DISK_WARNING_PERCENT.");
  }
  return {
    dataDir: readSetting(env, "SYLAS_DATA_DIR") ?? process.cwd(),
    diskWarningPercent: warning,
    diskCriticalPercent: critical,
    backupMaxAgeHours: integer(env, "SYLAS_BACKUP_MAX_AGE_HOURS", 26, 1, 24 * 30),
    restoreTestMaxAgeDays: integer(env, "SYLAS_RESTORE_TEST_MAX_AGE_DAYS", 100, 1, 3650),
    workerMaxSilenceSeconds: integer(env, "SYLAS_WORKER_MAX_SILENCE_SECONDS", 180, 30, 86_400),
  };
}

export type AnthropicSettings = {
  /** Clé fixée par le serveur (passe devant celle saisie dans Réglages › IA). */
  apiKey: string | undefined;
  /** Adresse de l'API : celle d'Anthropic, ou un faux serveur pendant les tests. */
  baseUrl: string;
};

/**
 * Accès à l'API Claude (lot 2, ADR 0017). La clé est facultative ici : Alex
 * peut aussi la saisir dans Réglages › IA (elle est alors chiffrée en base).
 * SYLAS_ANTHROPIC_BASE_URL ne sert qu'aux tests (faux serveur local).
 */
export function anthropicSettings(env: EnvSource = process.env): AnthropicSettings {
  const apiKey = readSetting(env, "ANTHROPIC_API_KEY");
  const raw = readSetting(env, "SYLAS_ANTHROPIC_BASE_URL") ?? "https://api.anthropic.com";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError("SYLAS_ANTHROPIC_BASE_URL n'est pas une URL valide.");
  }
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new ConfigError("SYLAS_ANTHROPIC_BASE_URL doit être en https:// (http:// seulement vers localhost, pour les tests).");
  }
  return { apiKey, baseUrl: url.origin };
}

/**
 * Service météo du briefing et du cockpit : Open-Meteo, gratuit et sans clé
 * (lot 2). SYLAS_WEATHER_BASE_URL ne sert qu'aux tests (faux serveur local).
 */
export function weatherBaseUrl(env: EnvSource = process.env): string {
  const raw = readSetting(env, "SYLAS_WEATHER_BASE_URL") ?? "https://api.open-meteo.com";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError("SYLAS_WEATHER_BASE_URL n'est pas une URL valide.");
  }
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new ConfigError("SYLAS_WEATHER_BASE_URL doit être en https:// (http:// seulement vers localhost, pour les tests).");
  }
  return url.origin;
}

export type LogLevel = "debug" | "info" | "warn" | "error";

export function logLevel(env: EnvSource = process.env): LogLevel {
  const value = (readSetting(env, "LOG_LEVEL") ?? "info").toLowerCase();
  if (value === "debug" || value === "info" || value === "warn" || value === "error") return value;
  throw new ConfigError("LOG_LEVEL doit valoir debug, info, warn ou error.");
}

/**
 * Dossier de la carte hors ligne (lot 6, ADR 0030) : fond de carte PMTiles,
 * polices et icônes posés sur le NAS (runbook carte-sur-le-nas.md). Absent :
 * la page Carte montre la liste des lieux et explique comment l'installer.
 */
export function mapDirectory(env: EnvSource = process.env): string | undefined {
  return readSetting(env, "SYLAS_MAP_DIR") || undefined;
}

/**
 * Service local d'empreintes (lot 7, ADR 0032) : Text Embeddings Inference sur
 * le NAS (profil Docker « notes »), pour la recherche « par le sens » dans les
 * notes. Absent : la recherche par le sens est coupée, la recherche par mots
 * reste.
 */
export function embeddingsService(env: EnvSource = process.env): { url: string; model: string } | undefined {
  const url = readSetting(env, "SYLAS_EMBEDDINGS_URL");
  if (!url) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ConfigError("SYLAS_EMBEDDINGS_URL doit être une adresse http(s), par exemple http://embeddings:80.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConfigError("SYLAS_EMBEDDINGS_URL doit être une adresse http(s), par exemple http://embeddings:80.");
  }
  return { url: url.replace(/\/+$/, ""), model: readSetting(env, "SYLAS_EMBEDDINGS_MODEL") ?? "intfloat/multilingual-e5-small" };
}

/**
 * L'adresse d'un moteur local (transcription, traduction) : un conteneur voisin, dont le nom n'a pas de point, ou la machine
 * elle-même. Un réglage ne peut donc pas envoyer un message ou un vocal à un service distant.
 */
function localEngineUrl(env: EnvSource, name: string, engine: string, example: string): string | undefined {
  const url = readSetting(env, name);
  if (!url) return undefined;
  const parsed = URL.canParse(url) ? new URL(url) : null;
  const local = parsed && (/^[a-z0-9-]+$/i.test(parsed.hostname) || parsed.hostname === "127.0.0.1");
  if (!parsed || parsed.protocol !== "http:" || !local || parsed.username || parsed.password)
    throw new ConfigError(`${name} doit désigner ${engine}, par exemple ${example}.`);
  return url.replace(/\/+$/, "");
}

/** Les modèles que l'image `deploy/transcription` sait télécharger et vérifier (ADR 0066). */
export const TRANSCRIPTION_MODELS = ["large-v3-turbo-q5_0", "medium-q5_0", "small-q5_1"] as const;

/**
 * Transcription locale des vocaux (V7, étape 17B, ADR 0066) : whisper.cpp, profil Docker « vocaux ». Absent : un vocal
 * s'écoute, il ne se lit pas. L'adresse ne mène jamais hors de la machine : pas de service distant par simple réglage.
 */
export function transcriptionService(env: EnvSource = process.env): { url: string; model: string } | undefined {
  const url = localEngineUrl(env, "SYLAS_TRANSCRIPTION_URL", "le moteur local", "http://transcription:8080");
  return url ? { url, model: readSetting(env, "SYLAS_TRANSCRIPTION_MODEL") ?? TRANSCRIPTION_MODELS[0] } : undefined;
}

/**
 * Lot 8 : Open Library, pour la fiche et la couverture d'un livre scanné
 * (ADR 0034). Par défaut le service public ; « off » coupe la recherche (la
 * fiche se remplit alors à la main). Les tests pointent vers un faux serveur.
 */
export function openLibraryService(env: EnvSource = process.env): { baseUrl: string; coversUrl: string } | undefined {
  const base = readSetting(env, "SYLAS_OPENLIBRARY_URL") ?? "https://openlibrary.org";
  if (base.toLowerCase() === "off") return undefined;
  const covers =
    readSetting(env, "SYLAS_OPENLIBRARY_COVERS_URL") ?? (base === "https://openlibrary.org" ? "https://covers.openlibrary.org" : base);
  for (const [name, value] of [
    ["SYLAS_OPENLIBRARY_URL", base],
    ["SYLAS_OPENLIBRARY_COVERS_URL", covers],
  ] as const) {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      throw new ConfigError(`${name} doit être une adresse http(s) (ou « off »).`);
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
      throw new ConfigError(`${name} doit être une adresse http(s) (ou « off »).`);
  }
  return { baseUrl: base.replace(/\/+$/, ""), coversUrl: covers.replace(/\/+$/, "") };
}

/**
 * Traducteur local des messages (V7, étape 17D, ADR 0067) : `deploy/traduction`, profil Docker « traduction ». Absent : pas
 * de bouton « Traduire ». L'adresse ne mène jamais hors de la machine : pas de service distant par simple réglage.
 */
export function translationService(env: EnvSource = process.env): { url: string } | undefined {
  const url = localEngineUrl(env, "SYLAS_TRANSLATION_URL", "le traducteur local", "http://traduction:8080");
  return url ? { url } : undefined;
}

/**
 * Lot 20 : iRail, pour les prochains trains des trajets habituels (SNCB).
 * Par défaut le service public ; « off » coupe tout appel (l'écran le dit).
 * Les tests pointent vers un faux serveur local.
 */
export function irailService(env: EnvSource = process.env): { baseUrl: string } | undefined {
  const base = readSetting(env, "SYLAS_IRAIL_URL") ?? "https://api.irail.be";
  if (base.toLowerCase() === "off") return undefined;
  let parsed: URL;
  try {
    parsed = new URL(base);
  } catch {
    throw new ConfigError("SYLAS_IRAIL_URL doit être une adresse https (ou « off »).");
  }
  const local = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) {
    throw new ConfigError("SYLAS_IRAIL_URL doit être en https:// (http:// seulement vers localhost, pour les tests).");
  }
  return { baseUrl: base.replace(/\/+$/, "") };
}

/**
 * Itinéraires Google (ADR 0086) : l'adresse de l'API Routes. Par défaut celle de Google ; « off » interdit tout
 * appel, même avec une clé branchée. Les tests pointent vers un faux serveur local.
 */
export function googleRoutesService(env: EnvSource = process.env): { baseUrl: string } | undefined {
  const base = readSetting(env, "SYLAS_GOOGLE_ROUTES_URL") ?? "https://routes.googleapis.com";
  if (base.toLowerCase() === "off") return undefined;
  let parsed: URL;
  try {
    parsed = new URL(base);
  } catch {
    throw new ConfigError("SYLAS_GOOGLE_ROUTES_URL doit être une adresse https (ou « off »).");
  }
  const local = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) {
    throw new ConfigError("SYLAS_GOOGLE_ROUTES_URL doit être en https:// (http:// seulement vers localhost, pour les tests).");
  }
  return { baseUrl: base.replace(/\/+$/, "") };
}

/**
 * Lot 20 : adresse de l'API Web de Slack, gardée dans le connecteur au
 * branchement. Toujours https://slack.com/api ; les tests pointent vers un
 * faux serveur local.
 */
export function slackApiUrl(env: EnvSource = process.env): string {
  const raw = readSetting(env, "SYLAS_SLACK_API_URL") ?? "https://slack.com/api";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError("SYLAS_SLACK_API_URL n'est pas une URL valide.");
  }
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new ConfigError("SYLAS_SLACK_API_URL doit être en https:// (http:// seulement vers localhost, pour les tests).");
  }
  return raw.replace(/\/+$/, "");
}

/**
 * Lot 20 : adresse de l'API personnelle de Garmin, gardée dans le connecteur
 * au branchement. Toujours https://personal.connectapi.garmin.com ; les tests
 * pointent vers un faux serveur local.
 */
export function garminApiUrl(env: EnvSource = process.env): string {
  const raw = readSetting(env, "SYLAS_GARMIN_API_URL") ?? "https://personal.connectapi.garmin.com";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError("SYLAS_GARMIN_API_URL n'est pas une URL valide.");
  }
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new ConfigError("SYLAS_GARMIN_API_URL doit être en https:// (http:// seulement vers localhost, pour les tests).");
  }
  return raw.replace(/\/+$/, "");
}

/**
 * Version de l'image en cours (SYLAS_VERSION, posée par deploy/mettre-a-jour.sh à
 * la construction : le commit court). `null` hors Docker, où elle n'a pas de sens.
 */
export function buildVersion(env: EnvSource = process.env): string | null {
  const value = readSetting(env, "SYLAS_VERSION");
  return value && /^[\w.-]{1,40}$/.test(value) ? value : null;
}
