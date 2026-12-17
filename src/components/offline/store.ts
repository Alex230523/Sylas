import { emptyState, type OfflineState } from "@/domains/offline/queue";

/**
 * La copie hors ligne dans le navigateur (lot 19, ADR 0049) : un seul
 * enregistrement IndexedDB, chiffré en AES-GCM par une clé WebCrypto créée
 * ici et NON exportable — le navigateur s'en sert, personne ne peut la lire.
 * Copier le disque ne donne donc qu'un texte chiffré ; un appareil
 * déverrouillé, lui, montre tout (c'est la limite écrite dans l'ADR).
 *
 * Tout passe par `updateOfflineState` sous un verrou du navigateur : deux
 * onglets ne s'écrasent pas.
 */
const DB_NAME = "sylas-hors-ligne";
const STORE = "coffre";
const KEY_ID = "cle";
const STATE_ID = "etat";
const LOCK = "sylas-hors-ligne";

/** WebCrypto n'existe qu'en contexte sécurisé (https par Tailscale, ou localhost). */
export function offlineSupported(): boolean {
  return typeof indexedDB !== "undefined" && typeof crypto !== "undefined" && crypto.subtle !== undefined && isSecureContext;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function open(): Promise<IDBDatabase> {
  const req = indexedDB.open(DB_NAME, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE);
  return request(req);
}

async function get<T>(db: IDBDatabase, id: string): Promise<T | undefined> {
  return request(db.transaction(STORE).objectStore(STORE).get(id)) as Promise<T | undefined>;
}

async function put(db: IDBDatabase, id: string, value: unknown): Promise<void> {
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(value, id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function key(db: IDBDatabase): Promise<CryptoKey> {
  const existing = await get<CryptoKey>(db, KEY_ID);
  if (existing) return existing;
  const created = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await put(db, KEY_ID, created);
  return created;
}

type Sealed = { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };

async function read(db: IDBDatabase): Promise<OfflineState> {
  const sealed = await get<Sealed>(db, STATE_ID);
  if (!sealed) return emptyState();
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.iv }, await key(db), sealed.data);
    return { ...emptyState(), ...(JSON.parse(new TextDecoder().decode(plain)) as Partial<OfflineState>) };
  } catch {
    // Clé perdue ou données abîmées : on repart de zéro plutôt que de bloquer la page.
    return emptyState();
  }
}

async function write(db: IDBDatabase, state: OfflineState): Promise<void> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(db), new TextEncoder().encode(JSON.stringify(state)));
  await put(db, STATE_ID, { iv, data } satisfies Sealed);
}

async function locked<T>(work: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(LOCK, work) : work();
}

export async function loadOfflineState(): Promise<OfflineState> {
  const db = await open();
  try {
    return await read(db);
  } finally {
    db.close();
  }
}

/** Lire, transformer, réécrire, sans qu'un autre onglet passe entre les deux. */
export async function updateOfflineState(change: (state: OfflineState) => OfflineState): Promise<OfflineState> {
  return locked(async () => {
    const db = await open();
    try {
      const next = change(await read(db));
      await write(db, next);
      return next;
    } finally {
      db.close();
    }
  });
}

/** À la déconnexion : la copie et sa clé disparaissent de l'appareil. */
export async function clearOfflineData(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}
