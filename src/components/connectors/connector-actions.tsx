"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "../use-api";

/** Actions d'un connecteur configuré : synchroniser maintenant, activer ou couper. */
export function ConnectorActions({ id, enabled }: { id: string; enabled: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMessage("");
    try {
      await work();
      setMessage(done);
      router.refresh();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="cluster">
      {enabled && (
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => run(() => api(`/api/connectors/${id}/sync`, { body: {} }), "Demandée : le worker s'en charge dans la minute.")}
        >
          Synchroniser
        </button>
      )}
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          run(
            () => api(`/api/connectors/${id}`, { method: "PATCH", body: { enabled: !enabled } }),
            enabled ? "Connecteur coupé." : "Connecteur activé.",
          )
        }
      >
        {enabled ? "Couper" : "Activer"}
      </button>
      {message && (
        <span role="status" className="tiny soft">
          {message}
        </span>
      )}
    </span>
  );
}
