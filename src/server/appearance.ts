import "server-only";
import { cache } from "react";
import { DEFAULT_APPEARANCE, getAppearance, surfaceOpacity, type Appearance } from "@/domains/appearance/appearance";
import { getPool } from "./runtime";
import { getOwnerSession } from "./session";

/**
 * L'apparence à poser sur <html> (Communication V7, étape 03), lue côté serveur pour que la première image
 * soit déjà la bonne : ni éclair de thème clair, ni fond qui arrive après coup. Le réglage est celui du
 * propriétaire ; les proches et les pages d'accès gardent l'apparence par défaut, sans l'image importée.
 * Un échec (base injoignable) ne fait jamais tomber une page : c'est l'apparence par défaut. Une seule
 * lecture par rendu (racine et coquille la demandent toutes deux).
 */
export const pageAppearance = cache(async (): Promise<Appearance> => {
  try {
    const session = await getOwnerSession();
    if (session?.role !== "owner") return DEFAULT_APPEARANCE;
    return await getAppearance(getPool());
  } catch {
    return DEFAULT_APPEARANCE;
  }
});

/** Les attributs de <html> : le thème et le fond par attribut, les opacités du verre par variable. */
export function appearanceAttributes(appearance: Appearance): {
  "data-theme": string;
  "data-wallpaper": string;
  "data-rail": string;
  "data-glass": string;
  style: Record<string, string>;
} {
  const opacity = surfaceOpacity(appearance.transparency);
  const style: Record<string, string> = {
    "--glass-frame": `${opacity.frame}%`,
    "--glass-panel": `${opacity.panel}%`,
    "--glass-list": `${opacity.list}%`,
    "--glass-reader": `${opacity.reader}%`,
  };
  if (appearance.wallpaper === "custom" && appearance.wallpaperDigest) {
    // L'empreinte dans l'adresse : une nouvelle image a une nouvelle adresse, donc rien de périmé en cache.
    style["--wallpaper-image"] = `url("/api/reglages/apparence/fond?v=${appearance.wallpaperDigest}")`;
  }
  return {
    "data-theme": appearance.theme,
    "data-wallpaper": appearance.wallpaper,
    "data-rail": appearance.rail,
    // Transparence à zéro : surfaces opaques, sans flou (moins de calcul, et le choix explicite d'Alex).
    "data-glass": appearance.transparency === 0 ? "opaque" : "frosted",
    style,
  };
}
