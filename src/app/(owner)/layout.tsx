import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { OfflineKeeper } from "@/components/offline/offline-keeper";
import { ComposerHost } from "@/components/mail/composer/composer-host";
import { ModuleTabs, SideNav } from "@/components/shell/nav";
import { ErrorAlerts } from "@/components/shell/error-alerts";
import { unreadCount } from "@/lib/notifications/notifications";
import { isModuleEnabled } from "@/lib/modules/settings";
import { countMessagesToHandle } from "@/domains/messages/counts";
import { platformsWithLogo } from "@/domains/messages/logos";
import { countMailViews } from "@/domains/mail/inbox";
import { getPool } from "@/server/runtime";
import { getOwnerSession } from "@/server/session";
import { pageAppearance } from "@/server/appearance";

/**
 * Coquille des pages privées : le menu latéral (recherche ⌘K, entrées du
 * quotidien, sections, état et heure) et le contenu. Chaque page vérifie EN
 * PLUS la session elle-même (requireOwnerPage) : une mise en page n'est pas
 * une barrière de sécurité.
 *
 * `modal` est l'emplacement des fenêtres (dossier `@modal`) : une adresse comme
 * `/projets/tigerstorm`, suivie depuis l'application, s'ouvre en fenêtre
 * par-dessus la page ; ouverte directement, c'est une page entière.
 */
export default async function OwnerLayout({ children, modal }: { children: React.ReactNode; modal: React.ReactNode }) {
  const session = await getOwnerSession();
  if (!session) redirect("/connexion");
  if (session.role !== "owner") redirect("/proches");
  const pool = getPool();
  // Le compteur « À traiter » du menu : un échec ne doit pas faire tomber toutes les pages.
  const [unread, toProcess, messages, logos] = await Promise.all([
    unreadCount(pool),
    countMailViews(pool).then(
      (c) => c["a-traiter"],
      () => null,
    ),
    isModuleEnabled(pool, "messages")
      .then((on) => (on ? countMessagesToHandle(pool) : 0))
      .catch(() => null),
    // Les plateformes dont le logo est déposé : la feuille de style remplace alors les deux lettres de la pastille.
    platformsWithLogo(pool).catch(() => []),
  ]);
  // SYLAS n'est joignable que par Tailscale (adresse *.ts.net) : ailleurs, c'est un accès local.
  const host = (await headers()).get("host") ?? "";
  const { rail } = await pageAppearance();
  const privateAccess = host.endsWith(".ts.net");

  return (
    <div className="shell" data-logos={logos.length ? logos.join(" ") : undefined}>
      <SideNav
        messages={messages}
        unread={unread}
        toProcess={toProcess}
        privateAccess={privateAccess}
        now={new Date().toISOString()}
        rail={rail}
      />
      {/* Une erreur qu'aucun écran n'a attrapée s'affiche au lieu d'un clic sans effet. */}
      <ErrorAlerts />
      <div className="content">
        <ModuleTabs />
        <main id="main">{children}</main>
      </div>
      {/* Fenêtres ouvertes par-dessus la page (lot 14B) : un projet, l'historique des habitudes. */}
      {modal}
      {/* V7 M11 : les fenêtres de rédaction, qui survivent à un changement de module. */}
      <ComposerHost />
      {/* Hors ligne (lot 19) : service worker, page préparée, copie chiffrée tenue à jour. */}
      <OfflineKeeper />
    </div>
  );
}
