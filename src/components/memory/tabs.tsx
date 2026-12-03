import Link from "next/link";

/** Onglets du module Voyages (lot 6) : la page courante est signalée (aria-current). */
const TRAVEL_TABS = [
  { href: "/voyages", label: "Voyages" },
  { href: "/voyages/carte", label: "Carte" },
  { href: "/voyages/lieux", label: "Lieux" },
] as const;

export function TravelTabs({ current }: { current: (typeof TRAVEL_TABS)[number]["href"] | null }) {
  return (
    <nav className="tabs" aria-label="Voyages">
      {TRAVEL_TABS.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={tab.href === current ? "page" : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** Onglets du Hall of Fame (lot 6). */
const HALL_TABS = [
  { href: "/hall-of-fame", label: "Trophées" },
  { href: "/hall-of-fame/billets", label: "Billets" },
  { href: "/hall-of-fame/objectifs", label: "Objectifs" },
  { href: "/hall-of-fame/bucket-list", label: "Bucket list" },
  { href: "/hall-of-fame/frise", label: "Frise" },
  { href: "/hall-of-fame/recap", label: "Récap" },
] as const;

export function HallTabs({ current }: { current: (typeof HALL_TABS)[number]["href"] }) {
  return (
    <nav className="tabs" aria-label="Hall of Fame">
      {HALL_TABS.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={tab.href === current ? "page" : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
