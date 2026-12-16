import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ModuleTabs, SideNav } from "@/components/shell/nav";
import { unreadCount } from "@/lib/notifications/notifications";
import { getPool } from "@/server/runtime";
import { getOwnerSession } from "@/server/session";

/**
 * Coquille des pages privées : le menu latéral (recherche ⌘K, entrées du
 * quotidien, sections, état et heure) et le contenu. Chaque page vérifie EN
 * PLUS la session elle-même (requireOwnerPage) : une mise en page n'est pas
 * une barrière de sécurité.
 */
export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  const session = await getOwnerSession();
  if (!session) redirect("/connexion");
  const unread = await unreadCount(getPool());
  // SYLAS n'est joignable que par Tailscale (adresse *.ts.net) : ailleurs, c'est un accès local.
  const host = (await headers()).get("host") ?? "";
  const privateAccess = host.endsWith(".ts.net");

  return (
    <div className="shell">
      <SideNav unread={unread} privateAccess={privateAccess} now={new Date().toISOString()} />
      <div className="content">
        <ModuleTabs />
        <main id="main">{children}</main>
      </div>
    </div>
  );
}
