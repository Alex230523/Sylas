"use client";

import { usePathname } from "next/navigation";
import { LinkButton } from "@/components/hud";
import { SETTING_GROUPS, settingPageOf } from "@/lib/settings/registry";

/**
 * Le fil commun des pages de réglage (01/01/2027, règle 10) : revenir aux Réglages, savoir dans quel groupe on est,
 * ouvrir l'écran que la page règle. Posé une fois par la mise en page : aucune page n'a à l'écrire, ni à l'oublier.
 */
export function SettingsTrail() {
  const page = settingPageOf(usePathname());
  if (!page) return null;
  const group = SETTING_GROUPS.find((g) => g.id === page.group);
  return (
    <nav className="cluster settings-trail" aria-label="Fil des réglages">
      <LinkButton href="/reglages" icon="back">
        Réglages
      </LinkButton>
      {group && <span className="tiny soft">{group.label}</span>}
      {page.module && (
        <LinkButton href={page.module.href} icon="next">
          Ouvrir {page.module.label}
        </LinkButton>
      )}
    </nav>
  );
}
