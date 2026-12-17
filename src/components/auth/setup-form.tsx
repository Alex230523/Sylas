"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitHandler } from "../forms";
import { api } from "../use-api";

/**
 * Formulaire d'installation (une seule fois) : jeton d'installation, nom,
 * email, mot de passe. Juste après, SYLAS demande d'ajouter une passkey et
 * d'activer le TOTP (réglages de sécurité) avant d'ouvrir le cockpit.
 */
export function SetupForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (form: FormData) => {
    setError("");
    const password = String(form.get("password") ?? "");
    if (password !== String(form.get("confirm") ?? "")) return setError("Les deux mots de passe diffèrent.");
    setBusy(true);
    try {
      await api("/api/installation", {
        body: {
          token: String(form.get("token") ?? ""),
          name: String(form.get("name") ?? ""),
          email: String(form.get("email") ?? ""),
          password,
        },
      });
      router.replace("/reglages/securite?premiere-connexion=1");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form method="post" onSubmit={submitHandler(submit)} className="stack">
      <p className="soft">Création du compte du propriétaire. Cette page ne sert qu&apos;une fois.</p>
      <label className="field">
        <span>Jeton d&apos;installation</span>
        <input className="input" name="token" type="password" autoComplete="off" required />
      </label>
      <label className="field">
        <span>Prénom</span>
        <input className="input" name="name" autoComplete="given-name" required maxLength={80} />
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
        Créer le compte
      </button>
      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
    </form>
  );
}
