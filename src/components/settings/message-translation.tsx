"use client";

import { useState } from "react";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";

/** Réglages › Messages › Traduction (17D) : le traducteur local est-il là, et répond-il ? */
export function TranslationTry() {
  const { busy, error, run } = useAction();
  const [result, setResult] = useState<{ original: string; text: string; ms: number } | null>(null);
  return (
    <div className="stack">
      <div>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() =>
            void run(
              async () => {
                setResult(null);
                setResult(await api("/api/messages/traduction/essai", { body: {} }));
              },
              undefined,
              { refresh: false },
            )
          }
        >
          {busy ? "Traduction…" : "Essayer le traducteur"}
        </button>
      </div>
      <Feedback error={error} notice="" />
      {result && (
        <p role="status">
          <span lang="nl">« {result.original} »</span> donne « {result.text} », en{" "}
          {(result.ms / 1000).toLocaleString("fr-BE", { maximumFractionDigits: 1 })} s.
        </p>
      )}
    </div>
  );
}
