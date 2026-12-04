import Link from "next/link";

/** Onglets des Notes (lot 7). */
const NOTES_TABS = [
  { href: "/notes", label: "Notes" },
  { href: "/notes/modeles", label: "Modèles" },
  { href: "/notes/citations", label: "Citations" },
] as const;

export function NotesTabs({ current }: { current: (typeof NOTES_TABS)[number]["href"] | null }) {
  return (
    <nav className="tabs" aria-label="Notes">
      {NOTES_TABS.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={tab.href === current ? "page" : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** Onglets du Homestead (lot 7). */
const HOMESTEAD_TABS = [
  { href: "/homestead", label: "Vue d'ensemble" },
  { href: "/homestead/plan", label: "Plan 3D" },
  { href: "/homestead/trouvailles", label: "Trouvailles" },
  { href: "/homestead/potager", label: "Potager" },
  { href: "/homestead/terrains", label: "Terrains" },
  { href: "/homestead/dossier", label: "Dossier de transmission" },
] as const;

export function HomesteadTabs({ current }: { current: (typeof HOMESTEAD_TABS)[number]["href"] | null }) {
  return (
    <nav className="tabs" aria-label="Homestead">
      {HOMESTEAD_TABS.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={tab.href === current ? "page" : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** Onglets de l'Inventaire (lot 8). */
const INVENTORY_TABS = [
  { href: "/inventaire", label: "Vue d'ensemble" },
  { href: "/inventaire/livres", label: "Livres" },
  { href: "/inventaire/objets", label: "Objets" },
  { href: "/inventaire/wishlist", label: "Wishlist" },
  { href: "/inventaire/prets", label: "Prêts" },
  { href: "/inventaire/assurance", label: "Pour l'assurance" },
] as const;

export function InventoryTabs({ current }: { current: (typeof INVENTORY_TABS)[number]["href"] | null }) {
  return (
    <nav className="tabs" aria-label="Inventaire">
      {INVENTORY_TABS.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={tab.href === current ? "page" : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
