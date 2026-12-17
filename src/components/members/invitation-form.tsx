"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitHandler } from "../forms";
import { api } from "../use-api";

/**
 * Création du compte d'un proche depuis son lien d'invitation. Juste après,
 * SYLAS demande une passkey et le second facteur (page Sécurité des proches).
 */
export function InvitationForm({ token, name }: { token: string; name: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (form: FormData) => {
    setError("");
    const password = String(form.get("password") ?? "");
    if (password !== String(form.get("confirm") ?? "")) return setError("Les deux mots de passe diffèrent.");
    setBusy(true);
    try {
      await api("/api/invitation", {
        body: { token, name: String(form.get("name") ?? ""), email: String(form.get("email") ?? ""), password },
      });
      router.replace("/proches/securite");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form method="post" onSubmit={submitHandler(submit)} className="stack">
      <label className="field">
        <span>Prénom</span>
        <input className="input" name="name" autoComplete="given-name" required maxLength={80} defaultValue={name} />
      </label>
      <label className="field">
        <span>Email</span>
        <input className="input" name="email" type="email" autoComplete="username" required />
      </label>
      <label className="field">
        <span>Mot de passe (12 caractères minimum)</span>
        <input className="input" name="password" type="password" autoComplete="new-password" required minLength={12} />
      </label>
      <label className="field">
        <span>Confirmer le mot de passe</span>
        <input className="input" name="confirm" type="password" autoComplete="new-password" required minLength={12} />
      </label>
      <button type="submit" className="btn primary" disabled={busy}>
        Créer mon compte
      </button>
      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
    </form>
  );
}
