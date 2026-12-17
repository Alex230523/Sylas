"use client";

import { useEffect } from "react";
import { offlineSupported } from "./store";
import { syncOffline } from "./sync";

/** Tenir la copie fraîche sans la demander à chaque page. */
const SYNC_EVERY_MS = 10 * 60_000;
/** Reprendre la page hors ligne et ses fichiers (une nouvelle version de SYLAS change leurs noms). */
const PREPARE_EVERY_MS = 6 * 60 * 60_000;
const PREPARED_AT = "sylas-hors-ligne-prepare";

/**
 * Posé dans la mise en page d'Alex (lot 19) : enregistre le service worker,
 * lui fait préparer la page hors ligne, et garde la copie chiffrée à jour.
 * Ne rend rien.
 */
export function OfflineKeeper() {
  useEffect(() => {
    if (!offlineSupported() || !("serviceWorker" in navigator)) return;
    let stopped = false;
    void navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        if (stopped || !navigator.onLine) return;
        let last = 0;
        try {
          last = Number(localStorage.getItem(PREPARED_AT) ?? 0);
        } catch {
          // Stockage refusé (navigation privée) : on prépare à chaque ouverture, c'est sans gravité.
        }
        if (Date.now() - last < PREPARE_EVERY_MS) return;
        registration.active?.postMessage({ type: "prepare-offline" });
        try {
          localStorage.setItem(PREPARED_AT, String(Date.now()));
        } catch {
          // Idem.
        }
      })
      .catch(() => undefined);
    const sync = () => {
      if (navigator.onLine) void syncOffline();
    };
    sync();
    const timer = window.setInterval(sync, SYNC_EVERY_MS);
    window.addEventListener("online", sync);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("online", sync);
    };
  }, []);
  return null;
}
