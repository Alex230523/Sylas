import type { ReactNode } from "react";
import { SettingsTrail } from "@/components/settings/settings-trail";

/**
 * Mise en page des Réglages : le fil commun au-dessus de chaque page de réglage (rien sur l'accueil). Ce n'est pas une
 * barrière de sécurité : chaque page appelle `requireOwnerPage()` elle-même.
 */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="stack">
      <SettingsTrail />
      {children}
    </div>
  );
}
