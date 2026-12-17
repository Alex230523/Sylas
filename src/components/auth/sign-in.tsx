"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitHandler } from "../forms";
import { authClient, authErrorMessage } from "./auth-client";

/**
 * Écran de connexion.
 * 1. Passkey (Face ID / Touch ID) : un geste, sans saisir l'email.
 * 2. Secours : email + mot de passe, puis code TOTP de l'application
 *    d'authentification (ou un code de récupération).
 */
type Step = "choice" | "password" | "totp" | "backup";

export function SignIn() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("choice");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const done = () => {
    router.replace("/");
    router.refresh();
  };

  const withBusy = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  const passkey = () =>
    withBusy(async () => {
      const result = await authClient.signIn.passkey();
      if (result?.error) setError(authErrorMessage(result.error) || "Passkey refusée ou annulée.");
      else done();
    });

  const password = (form: FormData) =>
    withBusy(async () => {
      const result = await authClient.signIn.email({
        email: String(form.get("email") ?? ""),
        password: String(form.get("password") ?? ""),
      });
      if (result.error) return setError(authErrorMessage(result.error));
      const data = result.data as { twoFactorRedirect?: boolean } | null;
      if (data?.twoFactorRedirect) setStep("totp");
      else done();
    });

  const totp = (form: FormData) =>
    withBusy(async () => {
      const result = await authClient.twoFactor.verifyTotp({ code: String(form.get("code") ?? "").replace(/\s/g, "") });
      if (result.error) setError(authErrorMessage(result.error));
      else done();
    });

  const backup = (form: FormData) =>
    withBusy(async () => {
      const result = await authClient.twoFactor.verifyBackupCode({ code: String(form.get("code") ?? "").trim() });
      if (result.error) setError(authErrorMessage(result.error));
      else done();
    });

  return (
    <div className="stack">
      {step === "choice" && (
        <>
          <button type="button" className="btn primary" onClick={passkey} disabled={busy}>
            Se connecter avec une passkey
          </button>
          <button type="button" className="btn" onClick={() => setStep("password")} disabled={busy}>
            Utiliser le mot de passe et le code de secours
          </button>
        </>
      )}

      {step === "password" && (
        <form method="post" onSubmit={submitHandler(password)} className="stack">
          <label className="field">
            <span>Email</span>
            <input className="input" name="email" type="email" autoComplete="username" required />
          </label>
          <label className="field">
            <span>Mot de passe</span>
            <input className="input" name="password" type="password" autoComplete="current-password" required minLength={12} />
          </label>
          <button type="submit" className="btn primary" disabled={busy}>
            Continuer
          </button>
          <button type="button" className="btn" onClick={() => setStep("choice")}>
            Retour
          </button>
        </form>
      )}

      {step === "totp" && (
        <form method="post" onSubmit={submitHandler(totp)} className="stack">
          <label className="field">
            <span>Code à 6 chiffres de l&apos;application d&apos;authentification</span>
            <input
              className="input code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]{6,7}"
              required
              autoFocus
            />
          </label>
          <button type="submit" className="btn primary" disabled={busy}>
            Valider
          </button>
          <button type="button" className="btn" onClick={() => setStep("backup")}>
            Utiliser un code de récupération
          </button>
        </form>
      )}

      {step === "backup" && (
        <form method="post" onSubmit={submitHandler(backup)} className="stack">
          <label className="field">
            <span>Code de récupération (usage unique)</span>
            <input className="input code" name="code" autoComplete="off" required autoFocus />
          </label>
          <button type="submit" className="btn primary" disabled={busy}>
            Valider
          </button>
          <button type="button" className="btn" onClick={() => setStep("totp")}>
            Revenir au code TOTP
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
    </div>
  );
}
