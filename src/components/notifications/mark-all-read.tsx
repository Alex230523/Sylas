"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { api } from "../use-api";

/** Bouton « Tout marquer comme lu » (PATCH /api/notifications). */
export function MarkAllRead() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  return (
    <div className="stack">
      <button
        type="button"
        className="btn small"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            try {
              setError("");
              await api("/api/notifications", { method: "PATCH", body: { all: true } });
              router.refresh();
            } catch (e) {
              setError((e as Error).message);
            }
          })
        }
      >
        Tout marquer comme lu
      </button>
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
    </div>
  );
}
