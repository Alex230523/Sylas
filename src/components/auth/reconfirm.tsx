"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient, authErrorMessage } from "./auth-client";

/**
 * « Reconfirmer avec Face ID » : une connexion par passkey sans quitter la
 * page. La nouvelle session a moins de 30 minutes : les zones sensibles
 * (santé, coffre des documents, clés) s'ouvrent, puis se referment seules.
 */
export function ReconfirmIdentity({ label = "Reconfirmer avec Face ID", onDone }: { label?: string; onDone?: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="stack">
      <div>
        <button
          type="button"
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              const result = await authClient.signIn.passkey();
              if (result?.error) setError(authErrorMessage(result.error) || "Passkey refusée ou annulée.");
              else {
                router.refresh();
                onDone?.();
              }
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Vérification…" : label}
        </button>
      </div>
      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
    </div>
  );
}
