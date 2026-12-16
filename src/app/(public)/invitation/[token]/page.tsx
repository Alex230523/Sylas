import { InvitationForm } from "@/components/members/invitation-form";
import { openInvitation, SPACES } from "@/domains/members/members";
import { getPool } from "@/server/runtime";

export const metadata = { title: "Invitation" };
// Jamais pré-rendue : une invitation s'use, et la CSP a besoin d'un nonce par requête.
export const dynamic = "force-dynamic";

/**
 * Page d'un lien d'invitation (lot 16) : un proche crée son compte, puis
 * ajoute une passkey et le second facteur avant d'entrer. Un lien usé, annulé
 * ou expiré ne dit rien de plus que « ne vaut plus ».
 */
export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invitation = await openInvitation(getPool(), decodeURIComponent(token));
  if (!invitation) {
    return (
      <div className="alert" data-tone="warning" role="alert">
        Ce lien d&apos;invitation ne vaut plus (déjà utilisé, annulé ou expiré). Demande-en un nouveau à Alex.
      </div>
    );
  }
  return (
    <div className="stack">
      <p className="soft">
        Bienvenue, {invitation.name}. Alex t&apos;invite dans SYLAS
        {invitation.spaces.length > 0 ? ` : ${invitation.spaces.map((s) => SPACES[s.space].label).join(", ")}.` : "."}
      </p>
      <InvitationForm token={decodeURIComponent(token)} name={invitation.name} />
    </div>
  );
}
