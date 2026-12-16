import Link from "next/link";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { Panel } from "@/components/hud";
import { MembersSettings } from "@/components/members/members-settings";
import { listInvitations, listMembers, MAX_MEMBERS, SPACES } from "@/domains/members/members";
import { isRecentAuth } from "@/lib/auth/owner";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Proches" };

/**
 * Réglages › Proches (lot 16, ADR 0046) : inviter jusqu'à cinq proches,
 * choisir les espaces qu'on leur ouvre, retirer un accès. Chaque geste exige
 * une connexion de moins de 10 minutes.
 */
export default async function MembersSettingsPage() {
  const session = await requireOwnerPage();
  const pool = getPool();
  const [members, invitations] = await Promise.all([listMembers(pool), listInvitations(pool)]);
  const spaces = Object.entries(SPACES).map(([id, s]) => ({ id, label: s.label, hint: s.hint, levels: [...s.levels] }));
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Proches</h1>
        <p className="page-intro">
          Cinq proches au plus. Tu choisis les espaces que tu leur ouvres ; le reste — finances, mails, journal, santé, documents — reste à
          toi seul. Ils entrent avec leur passkey et un second facteur, et par Tailscale (<Link href="/reglages/systeme">ton réseau</Link>).
        </p>
      </div>
      {!isRecentAuth(session.sessionCreatedAt) && (
        <section className="panel" aria-labelledby="confirmer">
          <h2 id="confirmer" className="lbl">
            <span>Confirmer ton identité</span>
          </h2>
          <p className="tiny soft">Inviter, ouvrir un espace ou retirer un accès demande une confirmation de moins de 10 minutes.</p>
          <ReconfirmIdentity />
        </section>
      )}
      <div className="g">
        <Panel
          id="proches"
          title={`Proches (${members.length + invitations.filter((i) => i.status === "pending").length}/${MAX_MEMBERS})`}
          span={12}
        >
          <MembersSettings
            members={members.map((m) => ({
              ...m,
              createdAt: m.createdAt.toISOString(),
              lastSignInAt: m.lastSignInAt?.toISOString() ?? null,
            }))}
            invitations={invitations.map((i) => ({ ...i, createdAt: i.createdAt.toISOString(), expiresAt: i.expiresAt.toISOString() }))}
            spaces={spaces}
            full={members.length + invitations.filter((i) => i.status === "pending").length >= MAX_MEMBERS}
          />
        </Panel>
      </div>
    </div>
  );
}
