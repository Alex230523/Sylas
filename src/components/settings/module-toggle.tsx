"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "../use-api";

/** Interrupteur d'un module livré (PATCH /api/modules/:id). */
export function ModuleToggle({ id, label, enabled }: { id: string; label: string; enabled: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <span className="cluster">
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={`${label} : ${enabled ? "activé" : "coupé"}`}
        className={enabled ? "btn small primary" : "btn small"}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await api(`/api/modules/${id}`, { method: "PATCH", body: { enabled: !enabled } });
            router.refresh();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {enabled ? "Activé" : "Coupé"}
      </button>
      {error && (
        <span role="alert" className="warn tiny">
          {error}
        </span>
      )}
    </span>
  );
}
