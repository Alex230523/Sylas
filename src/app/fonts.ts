import localFont from "next/font/local";

/**
 * Polices de l'interface, servies par SYLAS lui-même (next/font/local) : aucune
 * requête vers Google ou un CDN au chargement, conformément à la règle
 * « rien ne sort du NAS sans raison » et à la politique de contenu (CSP).
 *
 * Fichiers variables du sous-ensemble « latin » de Fontsource, qui couvre tout
 * le français (é, è, ç, œ, «  », €).
 * - Inter : texte de l'interface.
 * - JetBrains Mono : chiffres, étiquettes et heures (chasse fixe du HUD).
 */
export const inter = localFont({
  src: "../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-inter",
});

export const jetbrains = localFont({
  src: "../../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800",
  style: "normal",
  display: "swap",
  variable: "--font-jetbrains",
});

export const fontClass = `${inter.variable} ${jetbrains.variable}`;
