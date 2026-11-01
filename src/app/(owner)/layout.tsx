import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { CommandPalette } from "@/components/shell/command-palette";
import { Clock } from "@/components/shell/clock";
import { Nav } from "@/components/shell/nav";
import { unreadCount } from "@/lib/notifications/notifications";
import { getPool } from "@/server/runtime";
import { getOwnerSession } from "@/server/session";

/**
 * Coquille des pages privées : en-tête du cockpit (SYLAS, ⌘K, état, heure)
 * et navigation. Chaque page vérifie EN PLUS la session elle-même
 * (requireOwnerPage) : une mise en page n'est pas une barrière de sécurité.
 */
export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  const session = await getOwnerSession();
  if (!session) redirect("/connexion");
  const unread = await unreadCount(getPool());
  // Sur le NAS, SYLAS n'est joignable que par Tailscale (adresse *.ts.net).
  const host = (await headers()).get("host") ?? "";
  const privateAccess = host.endsWith(".ts.net");

  return (
    <div className="shell">
      <div className="container">
        <header className="header">
          <div className="brand">
            <strong>SYLAS</strong>
            <span className="mono muted tiny">SYSTÈME PERSONNEL · LOT 0</span>
          </div>
          <CommandPalette />
          <div className="status-line">
            <span>
              <span className="dot" aria-hidden="true" />
              BASE EN LIGNE
            </span>
            <span>
              <span className="dot" data-status={privateAccess ? "ok" : "unknown"} aria-hidden="true" />
              {privateAccess ? "TAILSCALE" : "ACCÈS LOCAL"}
            </span>
            <Clock initial={new Date().toISOString()} />
          </div>
        </header>
        <Nav unread={unread} />
        <main id="main">{children}</main>
      </div>
    </div>
  );
}
