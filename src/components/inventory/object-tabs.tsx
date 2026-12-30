import Link from "@/components/link";
import { ScrollTabs } from "@/components/scroll-tabs";

/** Les sous-onglets d'Objets (30/12/2026, demande d'Alex) : les objets, leurs prêts, et la liste pour l'assurance. */
const TABS = [
  { id: "objets", href: "/inventaire/objets", label: "Objets" },
  { id: "prets", href: "/inventaire/prets", label: "Prêts" },
  { id: "assurance", href: "/inventaire/assurance", label: "Pour l'assurance" },
] as const;

export function ObjectTabs({ current }: { current: (typeof TABS)[number]["id"] }) {
  return (
    <ScrollTabs label="Objets">
      {TABS.map((t) => (
        <Link key={t.id} href={t.href} aria-current={t.id === current ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </ScrollTabs>
  );
}
