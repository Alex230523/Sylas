import { redirect } from "next/navigation";
import { Orb } from "@/components/hud";
import { getOwnerSession } from "@/server/session";

/**
 * Coquille de l'espace des proches (lot 16) : sobre, sans le menu d'Alex.
 * Chaque page vérifie EN PLUS la session elle-même (requireMemberPage).
 */
export default async function MembersLayout({ children }: { children: React.ReactNode }) {
  const session = await getOwnerSession();
  if (!session) redirect("/connexion");
  if (session.role !== "member") redirect("/");
  return (
    <div className="members-shell">
      <header className="members-header">
        <Orb small />
        <span className="members-brand">SYLAS</span>
      </header>
      <main id="main">{children}</main>
    </div>
  );
}
