import { SecuritySettings } from "@/components/settings/security-settings";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sécurité" };

/**
 * Réglages de sécurité. Seule page privée accessible tant que la sécurité
 * n'est pas complète (passkey + TOTP) : c'est ici que se termine l'installation.
 */
export default async function SecurityPage() {
  const session = await requireOwnerPage({ allowIncompleteSecurity: true });
  const { complete, passkeys, twoFactorEnabled } = session.security;
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Sécurité</h1>
        <p className="page-intro">Passkey pour tous les jours, code TOTP et codes de récupération en secours, sessions de courte durée.</p>
      </div>
      {!complete && (
        <div className="alert" data-tone="warning" role="status">
          <strong>Dernière étape de l&apos;installation.</strong> Le cockpit s&apos;ouvre quand une passkey ET le second facteur sont
          configurés : {passkeys > 0 ? "passkey ✓" : "passkey à ajouter"} · {twoFactorEnabled ? "TOTP ✓" : "TOTP à activer"}.
        </div>
      )}
      <SecuritySettings twoFactorEnabled={twoFactorEnabled} currentSessionId={session.sessionId} />
    </div>
  );
}
