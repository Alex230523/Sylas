import { TabLinks } from "@/components/hud";

/**
 * Sous-onglets d'Aperçu (refonte des écrans Sport, 30/12/2026) : ce qui vaut pour tout le sport, quelle que
 * soit l'activité — le plan, les progrès, les objectifs, le matériel, le journal des séances, les conseils.
 * Les adresses ne changent pas : seules la place et la présentation des liens changent.
 */
const TABS = [
  { id: "apercu", href: "/sport", label: "Vue d'ensemble" },
  { id: "plan", href: "/sport/plan", label: "Plan" },
  { id: "conseils", href: "/sport/conseils", label: "Conseils" },
  { id: "progres", href: "/sport/progres", label: "Progrès" },
  // Les objectifs vivent dans leur module (Objectifs › Sport) : l'onglet y mène.
  { id: "objectifs", href: "/objectifs/sport", label: "Objectifs" },
  { id: "materiel", href: "/sport/materiel", label: "Matériel" },
  { id: "journal", href: "/sport/seances", label: "Journal" },
] as const;

export type SportOverviewTab = (typeof TABS)[number]["id"];

export function SportOverviewTabs({ current }: { current: SportOverviewTab }) {
  return <TabLinks label="Dans Aperçu" tabs={TABS.map((tab) => ({ href: tab.href, label: tab.label, current: tab.id === current }))} />;
}
