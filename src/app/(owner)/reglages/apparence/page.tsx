import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { getAppearance, MAX_WALLPAPER_BYTES } from "@/domains/appearance/appearance";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Apparence" };

/**
 * Réglages › Apparence (Communication V7, M4) : thème (Système, Clair, Sombre), fond intégré ou image
 * importée, transparence des panneaux. Le menu compact ou déplié se choisit par son bouton, dans le menu.
 */
export default async function AppearancePage() {
  await requireOwnerPage();
  const appearance = await getAppearance(getPool());
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Apparence</h1>
        <p className="page-intro">
          Chaque choix s&apos;essaie tout de suite sur cette page ; rien n&apos;est gardé avant « Appliquer ». L&apos;image importée reste
          sur SYLAS et n&apos;est montrée qu&apos;à toi.
        </p>
      </div>
      <section className="panel" aria-labelledby="t-apparence">
        <h2 id="t-apparence" className="lbl">
          <span>Thème, fond et transparence</span>
        </h2>
        <AppearanceSettings
          saved={{ theme: appearance.theme, wallpaper: appearance.wallpaper, transparency: appearance.transparency }}
          digest={appearance.wallpaperDigest}
          maxBytes={MAX_WALLPAPER_BYTES}
        />
      </section>
    </div>
  );
}
