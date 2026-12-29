import type { ReactNode } from "react";
import { HallTabs } from "@/components/memory/hall-tabs";

/** Le Hall of Fame garde ses pages : une rangée d'onglets à lui, sous ceux d'Objectifs. Pas une barrière : chaque page vérifie sa session. */
export default function HallLayout({ children }: { children: ReactNode }) {
  return (
    <div className="stack">
      <HallTabs />
      {children}
    </div>
  );
}
