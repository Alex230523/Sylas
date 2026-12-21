"use client";

import { useEffect, useState } from "react";
import { useAction } from "../use-action";
import { api } from "../use-api";

/**
 * « Action effectuée · Annuler » (V7 M7). Le dernier geste encore annulable est relu en base à chaque affichage :
 * il survit à une navigation ou à un rechargement. Le compte à rebours n'est qu'un repère ; c'est le serveur qui
 * dit si le délai est passé.
 */
export function UndoBar({ pending }: { pending: { group: string; until: string; label: string } | null }) {
  const [now, setNow] = useState(() => Date.now());
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [pending]);
  if (!pending) return null;
  const left = Math.ceil((new Date(pending.until).getTime() - now) / 1000);
  if (left <= 0 && !error) return null;
  return (
    <div className="undo-bar" role="status">
      <span>
        {error || `${pending.label} · encore ${left} s pour annuler`}
        <span className="sr">. Rien n&apos;est encore parti chez le fournisseur.</span>
      </span>
      {left > 0 && (
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void run(() => api("/api/mails/annuler", { body: { group: pending.group } }), "Geste annulé.")}
        >
          Annuler
        </button>
      )}
    </div>
  );
}
