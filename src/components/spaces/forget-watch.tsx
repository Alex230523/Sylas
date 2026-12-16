"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/** Oublier une lecture de ses profils Streameo (espace « Streameo », lot 16). */
export function ForgetWatch({ id, label }: { id: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="stack" style={{ gap: 4 }}>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/espaces/streameo/lectures/${encodeURIComponent(id)}`, { method: "DELETE" }))}
      >
        Oublier<span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}
