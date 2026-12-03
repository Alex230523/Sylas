import Link from "next/link";

/** Onglets du module Sport (lot 5) : la page courante est signalée (aria-current). */
const TABS = [
  { href: "/sport", label: "Aujourd'hui" },
  { href: "/sport/seances", label: "Séances" },
  { href: "/sport/plan", label: "Plan" },
  { href: "/sport/progres", label: "Progrès" },
  { href: "/sport/materiel", label: "Matériel" },
] as const;

export function SportTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <nav className="tabs" aria-label="Sport">
      {TABS.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={tab.href === current ? "page" : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** Onglets du module Journal et habitudes. */
const JOURNAL_TABS = [
  { href: "/journal", label: "Aujourd'hui" },
  { href: "/journal/habitudes", label: "Habitudes" },
] as const;

export function JournalTabs({ current }: { current: (typeof JOURNAL_TABS)[number]["href"] | null }) {
  return (
    <nav className="tabs" aria-label="Journal">
      {JOURNAL_TABS.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={tab.href === current ? "page" : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
