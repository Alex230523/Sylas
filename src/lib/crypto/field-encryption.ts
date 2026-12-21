import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Chiffrement des champs sensibles dans l'application (ADR 0007).
 *
 * Les dossiers du NAS sont déjà chiffrés, mais un dump de la base (ou une
 * sauvegarde mal protégée) ne doit pas exposer les jetons d'accès des
 * connecteurs, la santé ou les papiers d'identité. Ces champs sont chiffrés
 * avec AES-256-GCM et une clé qui vit HORS de la base (secret Docker).
 *
 * Format stocké (texte, sans point dans les parties) :
 *   v1.<idClé>.<iv base64url>.<tag base64url>.<chiffré base64url>
 *
 * - L'identifiant de clé permet la rotation : on ajoute une nouvelle clé en
 *   tête du trousseau, les anciennes restent lisibles.
 * - Le « contexte » (AAD) lie un chiffré à son emplacement, par exemple
 *   `connector:icloud:secrets`. Copier un chiffré dans une autre ligne ou une
 *   autre colonne le rend indéchiffrable : impossible de détourner un secret
 *   d'un connecteur vers un autre.
 */
export type Keyring = {
  /** Identifiant de la clé utilisée pour chiffrer. */
  activeId: string;
  keys: ReadonlyMap<string, Buffer>;
};

const VERSION = "v1";
const KEY_ID = /^[a-z0-9-]{1,32}$/;
const IV_BYTES = 12;
const KEY_BYTES = 32;

/** Lit `id:clé-base64[,id:clé-base64…]`. La première clé est la clé active. */
export function parseKeyring(spec: string): Keyring {
  const keys = new Map<string, Buffer>();
  let activeId: string | undefined;
  for (const part of spec
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)) {
    const separator = part.indexOf(":");
    if (separator <= 0) throw new Error("chaque clé s'écrit identifiant:clé-base64");
    const id = part.slice(0, separator);
    const key = Buffer.from(part.slice(separator + 1), "base64");
    if (!KEY_ID.test(id)) throw new Error(`identifiant de clé « ${id} » invalide (a-z, 0-9, tiret)`);
    if (key.length !== KEY_BYTES) throw new Error(`la clé « ${id} » doit faire 32 octets (44 caractères base64)`);
    if (keys.has(id)) throw new Error(`identifiant de clé « ${id} » en double`);
    keys.set(id, key);
    activeId ??= id;
  }
  if (!activeId) throw new Error("aucune clé");
  return { activeId, keys };
}

/** Nouvelle clé aléatoire de 32 octets, en base64 (pour npm run keys:generate). */
export function generateKey(): string {
  return randomBytes(KEY_BYTES).toString("base64");
}

export function encryptField(keyring: Keyring, plaintext: string, context: string): string {
  const key = keyring.keys.get(keyring.activeId);
  if (!key) throw new Error("clé active introuvable dans le trousseau");
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [VERSION, keyring.activeId, b64(iv), b64(cipher.getAuthTag()), b64(ciphertext)].join(".");
}

export function decryptField(keyring: Keyring, payload: string, context: string): string {
  const parts = payload.split(".");
  if (parts.length !== 5 || parts[0] !== VERSION) throw new Error("chiffré illisible (format inconnu)");
  const [, keyId, iv, tag, ciphertext] = parts as [string, string, string, string, string];
  const key = keyring.keys.get(keyId);
  if (!key) throw new Error(`clé « ${keyId} » absente du trousseau : impossible de déchiffrer`);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  try {
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    // Mauvaise clé, mauvais contexte ou donnée modifiée : GCM refuse, sans dire lequel.
    throw new Error("déchiffrement refusé (donnée altérée ou contexte différent)");
  }
}

/**
 * Chiffrement d'un FICHIER (coffre des documents, lot 3) : même clé, même
 * algorithme et même contexte que les champs, en binaire pour ne pas gonfler
 * de 33 % un fichier de 20 Mo en base64.
 *
 * Format : octet de version (1), longueur de l'identifiant de clé, identifiant
 * (ASCII), IV (12 octets), tag (16 octets), chiffré.
 */
const BYTES_VERSION = 1;
const TAG_BYTES = 16;

export function encryptBytes(keyring: Keyring, plaintext: Buffer, context: string): Buffer {
  const key = keyring.keys.get(keyring.activeId);
  if (!key) throw new Error("clé active introuvable dans le trousseau");
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const keyId = Buffer.from(keyring.activeId, "ascii");
  return Buffer.concat([Buffer.from([BYTES_VERSION, keyId.length]), keyId, iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptBytes(keyring: Keyring, payload: Buffer, context: string): Buffer {
  if (payload.length < 2 || payload[0] !== BYTES_VERSION) throw new Error("fichier chiffré illisible (format inconnu)");
  const keyIdLength = payload[1]!;
  const headerLength = 2 + keyIdLength + IV_BYTES + TAG_BYTES;
  if (payload.length < headerLength) throw new Error("fichier chiffré illisible (tronqué)");
  const keyId = payload.subarray(2, 2 + keyIdLength).toString("ascii");
  const key = keyring.keys.get(keyId);
  if (!key) throw new Error(`clé « ${keyId} » absente du trousseau : impossible de déchiffrer`);
  const ivStart = 2 + keyIdLength;
  const decipher = createDecipheriv("aes-256-gcm", key, payload.subarray(ivStart, ivStart + IV_BYTES));
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(payload.subarray(ivStart + IV_BYTES, headerLength));
  try {
    return Buffer.concat([decipher.update(payload.subarray(headerLength)), decipher.final()]);
  } catch {
    throw new Error("déchiffrement refusé (fichier altéré ou contexte différent)");
  }
}

/** Indique si un chiffré a été produit avec une autre clé que la clé active (à re-chiffrer). */
export function needsReencryption(keyring: Keyring, payload: string): boolean {
  return payload.split(".")[1] !== keyring.activeId;
}

/** Empreinte SHA-256 en hexadécimal (jetons stockés sous forme d'empreinte). */
export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Empreinte à clé d'un identifiant (`<idClé>.<HMAC-SHA256 hex>`), pour retrouver une ligne sans garder
 * l'identifiant en clair : sans la clé, impossible de vérifier qu'une valeur connue (un numéro dans un
 * identifiant de conversation) est dans la base. Le contexte sépare les usages, comme pour le chiffrement.
 */
export function keyedDigest(keyring: Keyring, value: string, context: string): string {
  return digestWith(keyring.activeId, keyring.keys.get(keyring.activeId)!, value, context);
}

/** Les empreintes de la valeur sous chaque clé du trousseau : une recherche trouve aussi ce qui précède une rotation. */
export function keyedDigests(keyring: Keyring, value: string, context: string): string[] {
  return [...keyring.keys].map(([id, key]) => digestWith(id, key, value, context));
}

function digestWith(id: string, key: Buffer, value: string, context: string): string {
  return `${id}.${createHmac("sha256", key).update(context).update("\0").update(value, "utf8").digest("hex")}`;
}

/** Comparaison à temps constant de deux chaînes (jetons, codes). */
export function safeEqual(a: string, b: string): boolean {
  const left = createHash("sha256").update(a, "utf8").digest();
  const right = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(left, right);
}

function b64(buffer: Buffer): string {
  return buffer.toString("base64url");
}
