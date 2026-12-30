"use client";

import { useRouter } from "next/navigation";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/** Demander un conseil à l'IA (30/12/2026) : à la demande seulement, chaque appel est compté dans le budget. */
export function AiAdviceRefresh({ label }: { label: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={async () => {
          if (await run(() => api("/api/sport/conseil-ia", { body: {} }))) router.refresh();
        }}
      >
        {busy ? "L'IA écrit…" : label}
      </button>
      <Feedback error={error} />
    </>
  );
}

export function AiAdviceClear() {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost"
        disabled={busy}
        onClick={async () => {
          if (await run(() => api("/api/sport/conseil-ia", { method: "DELETE" }))) router.refresh();
        }}
      >
        Effacer ce conseil
      </button>
      <Feedback error={error} />
    </>
  );
}
