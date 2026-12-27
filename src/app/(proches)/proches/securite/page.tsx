import Link from "@/components/link";
import { SecuritySettings } from "@/components/settings/security-settings";
import { requireMemberPage } from "@/server/session";

export const metadata = { title: "Sécurité" };

/**
 * Sécurité du compte d'un proche : la même exigence que pour Alex (ADR 0046),
 * une passkey ET le second facteur avant d'entrer dans ses espaces.
 */
export default async function MemberSecurityPage() {
  const session = await requireMemberPage({ allowIncompleteSecurity: true });
  const { complete, passkeys, twoFactorEnabled } = session.security;
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Sécurité</h1>
        <p className="page-intro">Une passkey pour tous les jours, un code TOTP et des codes de récupération en secours.</p>
      </div>
      {complete ? (
        <p className="soft">
          Ton compte est protégé. <Link href="/proches">Retour à mes espaces</Link>
        </p>
      ) : (
        <div className="alert" data-tone="warning" role="status">
          <strong>Dernière étape.</strong> Tes espaces s&apos;ouvrent quand une passkey ET le second facteur sont configurés :{" "}
          {passkeys > 0 ? "passkey ✓" : "passkey à ajouter"} · {twoFactorEnabled ? "TOTP ✓" : "TOTP à activer"}.
        </div>
      )}
      <SecuritySettings twoFactorEnabled={twoFactorEnabled} currentSessionId={session.sessionId} />
    </div>
  );
}
