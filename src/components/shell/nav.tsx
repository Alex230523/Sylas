"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Cockpit" },
  { href: "/taches", label: "Tâches" },
  { href: "/agenda", label: "Agenda" },
  { href: "/mails", label: "Mails" },
  { href: "/contacts", label: "Contacts" },
  { href: "/sante", label: "Santé" },
  { href: "/documents", label: "Documents" },
  { href: "/finances", label: "Finances" },
  { href: "/sport", label: "Sport" },
  { href: "/journal", label: "Journal" },
  { href: "/voyages", label: "Voyages" },
  { href: "/hall-of-fame", label: "Hall of Fame" },
  { href: "/notes", label: "Notes" },
  { href: "/homestead", label: "Homestead" },
  { href: "/inventaire", label: "Inventaire" },
  { href: "/maison", label: "Maison" },
  { href: "/streameo", label: "Streameo" },
  { href: "/assistant", label: "Assistant" },
  { href: "/hub", label: "Méga hub" },
  { href: "/automatisations", label: "Automatisations" },
  { href: "/connecteurs", label: "Connecteurs" },
  { href: "/reglages", label: "Réglages" },
] as const;

/** Navigation principale ; la page courante est signalée (aria-current). */
export function Nav({ unread }: { unread: number }) {
  const pathname = usePathname();
  return (
    <nav className="nav" aria-label="Navigation principale">
      {LINKS.map((link) => {
        const active = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
        return (
          <Link key={link.href} href={link.href} aria-current={active ? "page" : undefined}>
            {link.label}
            {link.href === "/" && unread > 0 && (
              <span className="count" aria-label={`${unread} notification${unread > 1 ? "s" : ""} non lue${unread > 1 ? "s" : ""}`}>
                {unread}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
