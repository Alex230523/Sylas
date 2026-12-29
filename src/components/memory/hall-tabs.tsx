"use client";

import { usePathname } from "next/navigation";
import { TabLinks } from "@/components/hud";

/** Les pages du Hall of Fame, depuis qu'il est un onglet d'Objectifs (ADR 0074) : la plus longue adresse qui commence le chemin. */
export const HALL_PAGES = [
  { href: "/hall-of-fame", label: "Trophées" },
  { href: "/hall-of-fame/billets", label: "Billets" },
  { href: "/hall-of-fame/objectifs", label: "Objectifs de l'année" },
  { href: "/hall-of-fame/bucket-list", label: "Bucket list" },
  { href: "/hall-of-fame/frise", label: "Frise" },
  { href: "/hall-of-fame/recap", label: "Récap" },
] as const;

export function HallTabs() {
  const pathname = usePathname();
  const current = [...HALL_PAGES]
    .sort((a, b) => b.href.length - a.href.length)
    .find((p) => pathname === p.href || pathname.startsWith(`${p.href}/`));
  return <TabLinks label="Hall of Fame" tabs={HALL_PAGES.map((p) => ({ ...p, current: p === current }))} />;
}
