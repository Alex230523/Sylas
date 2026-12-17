"use client";

import { forgetOfflineCopy } from "@/components/offline/sync";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { authClient, authErrorMessage } from "../auth/auth-client";
import { describeUserAgent } from "@/lib/auth/devices";
import { formatDateTime } from "../format";
import { submitHandler } from "../forms";
import { TotpQr } from "./totp-qr";

/**
 * Réglages de sécurité (ADR 0008) : passkeys, second facteur TOTP et codes
 * de récupération, sessions ouvertes, mot de passe.
 *
 * Better Auth exige une connexion « récente » (moins de 30 minutes) pour
 * ajouter une passkey ou lister les sessions. Si elle ne l'est plus, le
 * bouton « Reconfirmer » rouvre une session neuve avec une passkey.
 */
type PasskeyRow = { id: string; name?: string | null; createdAt: string | Date; deviceType?: string; backedUp?: boolean };
type SessionRow = {
  id: string;
  token: string;
  createdAt: string | Date;
  expiresAt: string | Date;
  ipAddress?: string | null;
  userAgent?: string | null;
};

export function SecuritySettings({ twoFactorEnabled, currentSessionId }: { twoFactorEnabled: boolean; currentSessionId: string }) {
  const router = useRouter();
  const [passkeys, setPasskeys] = useState<PasskeyRow[] | null>(null);
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [needsFresh, setNeedsFresh] = useState(false);
  const [busy, setBusy] = useState(false);
  const [enrollment, setEnrollment] = useState<{ uri: string; backupCodes: string[] } | null>(null);
  const [newCodes, setNewCodes] = useState<string[] | null>(null);

  const report = useCallback((error: { code?: string; message?: string; status?: number } | null | undefined, success?: string) => {
    if (error) {
      if (error.code === "SESSION_NOT_FRESH") setNeedsFresh(true);
      setMessage({ tone: "error", text: authErrorMessage(error) });
      return false;
    }
    if (success) setMessage({ tone: "ok", text: success });
    return true;
  }, []);

  const loadPasskeys = useCallback(async () => {
    const result = await authClient.passkey.listUserPasskeys();
    if (!result.error) setPasskeys((result.data ?? []) as PasskeyRow[]);
  }, []);

  const loadSessions = useCallback(async () => {
    const result = await authClient.listSessions();
    if (result.error) {
      if (result.error.code === "SESSION_NOT_FRESH") setNeedsFresh(true);
      setSessions(null);
    } else setSessions((result.data ?? []) as SessionRow[]);
  }, []);

  useEffect(() => {
    // Chargement initial depuis Better Auth (données côté client).
    // eslint-disable-next-line react-hooks/set-state-in-effect -- les setState arrivent après les appels réseau
    void loadPasskeys();
    void loadSessions();
  }, [loadPasskeys, loadSessions]);

  // Better Auth remplace la session lors de certains changements (activation du TOTP…) :
  // après chaque action réussie, on relit passkeys ET sessions, et la page serveur.
  const refreshAll = useCallback(async () => {
    router.refresh();
    await Promise.all([loadPasskeys(), loadSessions()]);
  }, [router, loadPasskeys, loadSessions]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  const reconfirm = () =>
    run(async () => {
      const result = await authClient.signIn.passkey();
      if (report(result?.error ?? null, "Identité reconfirmée.")) {
        setNeedsFresh(false);
        await refreshAll();
      }
    });

  const addPasskey = (data: FormData, form: HTMLFormElement) =>
    run(async () => {
      const name = String(data.get("name") ?? "").trim() || "Appareil";
      const result = await authClient.passkey.addPasskey({ name });
      if (report(result?.error ?? null, `Passkey « ${name} » ajoutée.`)) {
        form.reset();
        await refreshAll();
      }
    });

  const deletePasskey = (row: PasskeyRow) =>
    run(async () => {
      if (!window.confirm(`Supprimer la passkey « ${row.name ?? "sans nom"} » ?`)) return;
      const result = await authClient.passkey.deletePasskey({ id: row.id });
      if (report(result.error, "Passkey supprimée.")) await refreshAll();
    });

  const startTotp = (form: FormData) =>
    run(async () => {
      const result = await authClient.twoFactor.enable({ password: String(form.get("password") ?? "") });
      // SYLAS n'utilise que le TOTP (pas de code envoyé par email) : la réponse contient le secret et les codes.
      if (report(result.error) && result.data && "totpURI" in result.data) {
        setEnrollment({ uri: result.data.totpURI, backupCodes: result.data.backupCodes });
      }
    });

  const confirmTotp = (form: FormData) =>
    run(async () => {
      const result = await authClient.twoFactor.verifyTotp({ code: String(form.get("code") ?? "").replace(/\s/g, "") });
      if (report(result.error, "Second facteur activé.")) {
        setEnrollment(null);
        await refreshAll();
      }
    });

  // Téléphone perdu ou changé : l'ancien secret TOTP est désactivé, un nouveau est enrôlé
  // (QR code, nouveaux codes de récupération). Le cockpit reste fermé tant que le nouveau
  // n'est pas confirmé par un premier code.
  const replaceTotp = (data: FormData) =>
    run(async () => {
      const password = String(data.get("password") ?? "");
      const disabled = await authClient.twoFactor.disable({ password });
      if (!report(disabled.error)) return;
      const result = await authClient.twoFactor.enable({ password });
      if (report(result.error) && result.data && "totpURI" in result.data) {
        setNewCodes(null);
        setEnrollment({ uri: result.data.totpURI, backupCodes: result.data.backupCodes });
      }
      await refreshAll();
    });

  const regenerateCodes = (data: FormData, form: HTMLFormElement) =>
    run(async () => {
      const result = await authClient.twoFactor.generateBackupCodes({ password: String(data.get("password") ?? "") });
      if (report(result.error, "Nouveaux codes générés ; les anciens ne fonctionnent plus.") && result.data) {
        form.reset();
        setNewCodes(result.data.backupCodes);
      }
    });

  const revoke = (row: SessionRow) =>
    run(async () => {
      const result = await authClient.revokeSession({ token: row.token });
      if (report(result.error, "Session fermée.")) await loadSessions();
    });

  const revokeOthers = () =>
    run(async () => {
      const result = await authClient.revokeOtherSessions();
      if (report(result.error, "Les autres appareils sont déconnectés.")) await loadSessions();
    });

  const changePassword = (data: FormData, form: HTMLFormElement) =>
    run(async () => {
      const next = String(data.get("next") ?? "");
      if (next !== String(data.get("confirm") ?? ""))
        return void setMessage({ tone: "error", text: "Les deux nouveaux mots de passe diffèrent." });
      const result = await authClient.changePassword({
        currentPassword: String(data.get("current") ?? ""),
        newPassword: next,
        revokeOtherSessions: true,
      });
      if (report(result.error, "Mot de passe changé ; les autres appareils sont déconnectés.")) form.reset();
    });

  const signOut = () => run(async () => void (await forgetOfflineCopy(), await authClient.signOut(), router.replace("/connexion")));

  return (
    <div className="g">
      {message && (
        <div
          className="s12 alert"
          data-tone={message.tone === "error" ? "critical" : undefined}
          role={message.tone === "error" ? "alert" : "status"}
        >
          {message.text}
          {needsFresh && (
            <button type="button" className="btn small" style={{ marginLeft: 12 }} onClick={reconfirm} disabled={busy}>
              Reconfirmer avec une passkey
            </button>
          )}
        </div>
      )}

      <section className="panel s6" aria-labelledby="t-passkeys">
        <h2 id="t-passkeys" className="lbl">
          <span>Passkeys</span>
          <b>{passkeys?.length ?? "…"}</b>
        </h2>
        <p className="soft" style={{ marginBottom: 12 }}>
          Connexion quotidienne par Face ID ou Touch ID. Ajoute une passkey sur chaque appareil (iPhone, Mac) ; avec le trousseau iCloud,
          elle se synchronise entre tes appareils Apple.
        </p>
        {passkeys && passkeys.length > 0 && (
          <ul className="list" style={{ marginBottom: 14 }}>
            {passkeys.map((p) => (
              <li key={p.id} className="row">
                <span>
                  {p.name ?? "Sans nom"} <span className="muted tiny mono">· {formatDateTime(p.createdAt)}</span>
                  {p.backedUp && (
                    <span className="chip" style={{ marginLeft: 8 }}>
                      Synchronisée
                    </span>
                  )}
                </span>
                <button type="button" className="btn small danger" onClick={() => deletePasskey(p)} disabled={busy}>
                  Supprimer
                </button>
              </li>
            ))}
          </ul>
        )}
        <form method="post" onSubmit={submitHandler(addPasskey)} className="cluster">
          <label className="field" style={{ flex: 1 }}>
            <span>Nom de l&apos;appareil</span>
            <input className="input" name="name" placeholder="iPhone d'Alex" maxLength={60} />
          </label>
          <button type="submit" className="btn primary" disabled={busy} style={{ alignSelf: "flex-end" }}>
            Ajouter une passkey
          </button>
        </form>
      </section>

      <section className="panel s6" aria-labelledby="t-totp">
        <h2 id="t-totp" className="lbl">
          <span>Code de secours (TOTP)</span>
          <b>{twoFactorEnabled ? "Actif" : "Inactif"}</b>
        </h2>
        {!twoFactorEnabled && !enrollment && (
          <form method="post" onSubmit={submitHandler(startTotp)} className="stack">
            <p className="soft">
              Le second facteur protège la connexion par mot de passe. Il faut une application d&apos;authentification (Codes de
              vérification de l&apos;iPhone, 1Password, Bitwarden…).
            </p>
            <label className="field">
              <span>Mot de passe actuel</span>
              <input className="input" name="password" type="password" autoComplete="current-password" required />
            </label>
            <button type="submit" className="btn primary" disabled={busy}>
              Activer le second facteur
            </button>
          </form>
        )}
        {enrollment && (
          <div className="stack">
            <p className="soft">1. Scanne ce QR code (ou ouvre le lien sur l&apos;iPhone) dans ton application d&apos;authentification.</p>
            <div className="cluster" style={{ alignItems: "flex-start" }}>
              <TotpQr uri={enrollment.uri} />
              <a className="btn small" href={enrollment.uri}>
                Ouvrir dans l&apos;app
              </a>
            </div>
            <p className="soft">2. Range ces codes de récupération dans Bitwarden : chacun sert une fois si tu perds ton téléphone.</p>
            <div className="codes" aria-label="Codes de récupération">
              {enrollment.backupCodes.map((code) => (
                <span key={code}>{code}</span>
              ))}
            </div>
            <form method="post" onSubmit={submitHandler(confirmTotp)} className="stack">
              <label className="field">
                <span>3. Code à 6 chiffres affiché par l&apos;application</span>
                <input className="input code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required />
              </label>
              <button type="submit" className="btn primary" disabled={busy}>
                Confirmer et activer
              </button>
            </form>
          </div>
        )}
        {twoFactorEnabled && !enrollment && (
          <form method="post" onSubmit={submitHandler(regenerateCodes)} className="stack">
            <p className="soft">Codes de récupération perdus ou utilisés ? Génère-en de nouveaux (les anciens seront annulés).</p>
            <label className="field">
              <span>Mot de passe actuel</span>
              <input className="input" name="password" type="password" autoComplete="current-password" required />
            </label>
            <button type="submit" className="btn" disabled={busy}>
              Nouveaux codes de récupération
            </button>
            {newCodes && (
              <div className="codes" aria-label="Nouveaux codes de récupération">
                {newCodes.map((code) => (
                  <span key={code}>{code}</span>
                ))}
              </div>
            )}
          </form>
        )}
        {twoFactorEnabled && !enrollment && (
          <form method="post" onSubmit={submitHandler(replaceTotp)} className="stack" style={{ marginTop: 18 }}>
            <p className="soft">
              Téléphone perdu ou changé ? Remplace l&apos;application d&apos;authentification : l&apos;ancien code cesse de fonctionner.
            </p>
            <label className="field">
              <span>Mot de passe pour confirmer le remplacement</span>
              <input className="input" name="password" type="password" autoComplete="current-password" required />
            </label>
            <button type="submit" className="btn" disabled={busy}>
              Remplacer l&apos;application d&apos;authentification
            </button>
          </form>
        )}
      </section>

      <section className="panel s8" aria-labelledby="t-sessions">
        <h2 id="t-sessions" className="lbl">
          <span>Sessions ouvertes</span>
          <b>{sessions?.length ?? "—"}</b>
        </h2>
        {sessions === null ? (
          <div className="stack">
            <p className="empty">La liste des sessions demande une connexion de moins de 30 minutes.</p>
            <button type="button" className="btn small" onClick={reconfirm} disabled={busy}>
              Reconfirmer avec une passkey
            </button>
          </div>
        ) : (
          // Atteignable au clavier : sur un écran étroit (espace des proches, téléphone), le tableau défile.
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Sessions ouvertes">
            <table className="table">
              <caption className="sr">Sessions ouvertes sur tes appareils</caption>
              <thead>
                <tr>
                  <th scope="col">Appareil</th>
                  <th scope="col">Adresse</th>
                  <th scope="col">Ouverte</th>
                  <th scope="col">Expire</th>
                  <th scope="col">
                    <span className="sr">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {describeUserAgent(s.userAgent)}
                      {s.id === currentSessionId && (
                        <span className="chip" style={{ marginLeft: 8 }}>
                          Cet appareil
                        </span>
                      )}
                    </td>
                    <td className="mono tiny">{s.ipAddress ?? "—"}</td>
                    <td className="mono tiny">{formatDateTime(s.createdAt)}</td>
                    <td className="mono tiny">{formatDateTime(s.expiresAt)}</td>
                    <td>
                      {s.id !== currentSessionId && (
                        <button type="button" className="btn small danger" onClick={() => revoke(s)} disabled={busy}>
                          Fermer
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="cluster" style={{ marginTop: 12 }}>
          <button type="button" className="btn small" onClick={revokeOthers} disabled={busy}>
            Déconnecter les autres appareils
          </button>
          <button type="button" className="btn small" onClick={signOut} disabled={busy}>
            Me déconnecter
          </button>
        </div>
      </section>

      <section className="panel s4" aria-labelledby="t-password">
        <h2 id="t-password" className="lbl">
          <span>Mot de passe</span>
        </h2>
        <form method="post" onSubmit={submitHandler(changePassword)} className="stack">
          <label className="field">
            <span>Actuel</span>
            <input className="input" name="current" type="password" autoComplete="current-password" required />
          </label>
          <label className="field">
            <span>Nouveau (12 caractères minimum)</span>
            <input className="input" name="next" type="password" autoComplete="new-password" required minLength={12} />
          </label>
          <label className="field">
            <span>Confirmer</span>
            <input className="input" name="confirm" type="password" autoComplete="new-password" required minLength={12} />
          </label>
          <button type="submit" className="btn" disabled={busy}>
            Changer le mot de passe
          </button>
        </form>
      </section>
    </div>
  );
}
