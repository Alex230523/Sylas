import localFont from "next/font/local";

/**
 * Polices de l'interface, servies par SYLAS lui-même (next/font/local) : aucune
 * requête vers Google ou un CDN au chargement, conformément à la règle
 * « rien ne sort du NAS sans raison » et à la politique de contenu (CSP).
 *
 * Fichiers variables du sous-ensemble « latin » de Fontsource, qui couvre tout
 * le français (é, è, ç, œ, «  », €).
 * - Plus Jakarta Sans : texte de l'interface depuis le style Givre (ADR 0057).
 * - Inter : police de repli, et texte des mails affichés tels qu'ils ont été écrits.
 * - JetBrains Mono : code, jetons et codes à usage unique (--font-code) ; les
 *   chiffres utilisent la police de l'interface en largeur égale (classe .mono).
 */
export const jakarta = localFont({
  src: "../../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2",
  weight: "200 800",
  style: "normal",
  display: "swap",
  variable: "--font-jakarta",
});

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

export const fontClass = `${jakarta.variable} ${inter.variable} ${jetbrains.variable}`;
