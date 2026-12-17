import { settle, withSnapshot, type OfflineOutcome, type OfflineState } from "@/domains/offline/queue";
import type { OfflineSnapshot } from "@/domains/offline/snapshot";
import { clearOfflineData, loadOfflineState, offlineSupported, updateOfflineState } from "./store";

export type SyncResult = { state: OfflineState; status: "ok" | "offline" | "session" };

/** Au-delà, le réseau est considéré absent : la page ne reste pas suspendue. */
const TIMEOUT_MS = 15_000;

let running: Promise<SyncResult> | null = null;

/**
 * Synchroniser (lot 19) : envoyer ce qui attend, puis reprendre la copie du
 * serveur. Le verrou n'est jamais tenu pendant le réseau : une action faite
 * pendant l'envoi est gardée pour le suivant. Renvoyer deux fois les mêmes
 * opérations (deux onglets, une réponse perdue) ne refait rien côté serveur.
 */
export function syncOffline(): Promise<SyncResult> {
  running ??= run().finally(() => (running = null));
  return running;
}

async function run(): Promise<SyncResult> {
  let state = await loadOfflineState();
  try {
    if (state.pending.length > 0) {
      const response = await fetch("/api/hors-ligne/operations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ operations: state.pending.slice(0, 200) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 401 || response.status === 403) return { state, status: "session" };
      if (!response.ok) return { state, status: "offline" };
      const { results } = (await response.json()) as { results: OfflineOutcome[] };
      state = await updateOfflineState((current) => settle(current, results));
    }
    const response = await fetch("/api/hors-ligne/donnees", { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.status === 401 || response.status === 403) return { state, status: "session" };
    if (!response.ok) return { state, status: "offline" };
    const snapshot = (await response.json()) as OfflineSnapshot;
    state = await updateOfflineState((current) => withSnapshot(current, snapshot));
    return { state, status: "ok" };
  } catch {
    return { state, status: "offline" };
  }
}

/**
 * À la déconnexion : envoyer ce qui attend (si le réseau le permet), puis
 * effacer la copie et sa clé de l'appareil.
 */
export async function forgetOfflineCopy(): Promise<void> {
  try {
    if (offlineSupported()) await syncOffline();
  } finally {
    await clearOfflineData();
  }
}
