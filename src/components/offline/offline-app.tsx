"use client";

import Link from "@/components/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { dismissRefusals, dropConflict, offlineView, reapplyConflict, type OfflineState } from "@/domains/offline/queue";
import { OfflineAgenda, OfflineNotes, OfflineTasks, type Act } from "./offline-lists";
import { loadOfflineState, offlineSupported, updateOfflineState } from "./store";
import { syncOffline, type SyncResult } from "./sync";

const DATE_TIME = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

const noSubscription = () => () => undefined;
function onConnectivity(change: () => void) {
  window.addEventListener("online", change);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", change);
    window.removeEventListener("offline", change);
  };
}
/** Le chemin que le service worker n'a pas pu ouvrir : lu dans l'adresse, car la page servie sans réseau est la copie en cache. */
function fromPath(): string | null {
  const depuis = new URLSearchParams(window.location.search).get("depuis");
  return depuis && /^\/[\w\-/]{0,120}$/.test(depuis) ? depuis : null;
}

const REFUSAL_LABELS: Record<string, string> = {
  "tasks.create": "Tâche",
  "tasks.update": "Modification de tâche",
  "calendar.event.create": "Événement",
  "notes.note.create": "Note",
};

/**
 * La page hors ligne (lot 19, ADR 0049) : elle ne lit que la copie chiffrée
 * de l'appareil, et chaque geste rejoint la file d'attente. La synchro part
 * à l'ouverture, au retour du réseau et au bouton.
 */
export function OfflineApp() {
  const [state, setState] = useState<OfflineState | null>(null);
  const online = useSyncExternalStore(
    onConnectivity,
    () => navigator.onLine,
    () => true,
  );
  const [status, setStatus] = useState<SyncResult["status"] | "syncing" | null>(null);
  // Le serveur ne sait pas ce que permet le navigateur : « oui » jusqu'à l'hydratation.
  const supported = useSyncExternalStore(noSubscription, offlineSupported, () => true);
  const from = useSyncExternalStore(noSubscription, fromPath, () => null);

  const sync = useCallback(async () => {
    setStatus("syncing");
    const result = await syncOffline();
    setState(result.state);
    setStatus(result.status);
  }, []);

  useEffect(() => {
    if (!offlineSupported()) return;
    void loadOfflineState().then((loaded) => {
      setState(loaded);
      if (navigator.onLine) void sync();
    });
    const up = () => void sync();
    window.addEventListener("online", up);
    return () => window.removeEventListener("online", up);
  }, [sync]);

  const act: Act = useCallback(
    async (change) => {
      setState(await updateOfflineState(change));
      if (navigator.onLine) await sync();
    },
    [sync],
  );
  const stamp = () => ({ id: crypto.randomUUID(), now: new Date() });

  if (!supported) {
    return (
      <div className="alert" data-tone="warning" role="alert">
        Le hors-ligne demande une connexion sécurisée (l&apos;adresse Tailscale en https) : ce navigateur ne peut pas chiffrer la copie ici.
      </div>
    );
  }
  const view = state ? offlineView(state) : null;
  const syncedAt = state?.snapshot?.at;
  return (
    <div className="stack">
      {from && (
        <p className="alert" role="note">
          La page {from} demande le réseau : voici ta copie hors ligne.
        </p>
      )}
      <section className="panel" aria-labelledby="t-synchro">
        <h2 id="t-synchro" className="lbl">
          <span>Synchronisation</span>
          <span>{online ? "En ligne" : "Sans réseau"}</span>
        </h2>
        <div className="cluster offline-status" role="status">
          <span>{syncedAt ? `Dernière synchro : ${DATE_TIME.format(new Date(syncedAt))}` : "Jamais synchronisé sur cet appareil."}</span>
          <span className="muted">
            {state === null
              ? "Lecture de la copie…"
              : state.pending.length === 0
                ? "Rien en attente."
                : `${state.pending.length} modification${state.pending.length > 1 ? "s" : ""} en attente.`}
          </span>
          {status === "syncing" && <span className="muted">Synchronisation…</span>}
          {status === "offline" && online && <span className="muted">Serveur injoignable pour l&apos;instant.</span>}
        </div>
        {status === "session" && (
          <p className="alert" data-tone="warning">
            Ta session a expiré : <Link href="/connexion">reconnecte-toi</Link> pour envoyer tes modifications.
          </p>
        )}
        <div className="cluster">
          <button type="button" className="btn primary" onClick={() => void sync()} disabled={status === "syncing" || !online}>
            Synchroniser maintenant
          </button>
          {/* Sans réseau, le service worker ramène ici. */}
          <Link className="btn" href="/" prefetch={false}>
            Revenir à SYLAS
          </Link>
        </div>
      </section>

      {state && state.conflicts.length > 0 && (
        <section className="panel" aria-labelledby="t-conflits">
          <h2 id="t-conflits" className="lbl">
            <span>À trancher</span>
            <span>{state.conflicts.length}</span>
          </h2>
          <ul className="list">
            {state.conflicts.map((conflict, index) => {
              const title = conflict.op.input.title ?? state.snapshot?.tasks.find((t) => t.id === conflict.op.itemId)?.title ?? "Tâche";
              return (
                <li key={conflict.op.id} className="stack">
                  <p>
                    « {title} » : {conflict.message}. Ta modification n&apos;a pas été appliquée.
                  </p>
                  <div className="cluster">
                    <button type="button" className="btn small" onClick={() => void act((s) => dropConflict(s, index))}>
                      Garder la version du serveur
                    </button>
                    <button type="button" className="btn small" onClick={() => void act((s) => reapplyConflict(s, index, stamp()))}>
                      Réappliquer ma modification
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {state && state.refused.length > 0 && (
        <section className="panel" aria-labelledby="t-refus">
          <h2 id="t-refus" className="lbl">
            <span>Refusé par le serveur</span>
            <span>{state.refused.length}</span>
          </h2>
          <ul className="list">
            {state.refused.map((refusal) => (
              <li key={refusal.op.id}>
                {REFUSAL_LABELS[refusal.op.action]} « {refusal.op.input.title ?? "sans titre"} » : {refusal.message}.
              </li>
            ))}
          </ul>
          <button type="button" className="btn small" onClick={() => void act(dismissRefusals)}>
            Effacer cette liste
          </button>
        </section>
      )}

      {view && state && (
        <div className="g">
          <OfflineTasks tasks={view.tasks} contexts={state.snapshot?.contexts ?? []} act={act} stamp={stamp} />
          <OfflineAgenda events={view.events} act={act} stamp={stamp} today={state.snapshot?.today ?? null} />
          <OfflineNotes notes={view.notes} act={act} stamp={stamp} />
        </div>
      )}
    </div>
  );
}
