import type { Metadata, Viewport } from "next";
import { appearanceAttributes, pageAppearance } from "@/server/appearance";
import { fontClass } from "./fonts";
import "./globals.css";

/**
 * Mise en page racine : langue, polices, icônes et manifeste PWA (installation
 * sur l'écran d'accueil de l'iPhone). Les pages privées ajoutent l'en-tête du
 * cockpit dans src/app/(owner)/layout.tsx ; les pages d'accès (connexion,
 * installation) ont leur propre mise en page dans src/app/(public)/layout.tsx.
 */
export const metadata: Metadata = {
  title: { default: "SYLAS", template: "%s · SYLAS" },
  applicationName: "SYLAS",
  description: "Système personnel d'Alex",
  // Application privée : jamais indexée, même si une adresse fuitait.
  robots: { index: false, follow: false },
  icons: {
    // Safari ne lit pas une icône SVG : sans image matricielle, « Ajouter au Dock » dessinait la première lettre
    // du titre de la page (un « M » depuis Mails). Le .ico et les PNG sont pour lui ; le SVG reste pour les autres.
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    // 180 px pour l'iPhone ; 512 px pour le Dock du Mac, où 180 px serait flou.
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180" },
      { url: "/apple-touch-icon-512.png", sizes: "512x512" },
    ],
  },
  appleWebApp: { capable: true, title: "SYLAS", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f7f9" },
    { media: "(prefers-color-scheme: dark)", color: "#121418" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Thème, fond et verre posés dès le HTML (Communication V7, étape 03) : aucun éclair du mauvais thème.
  const appearance = appearanceAttributes(await pageAppearance());
  return (
    <html lang="fr" className={fontClass} {...appearance}>
      <body>
        <a className="skip" href="#main">
          Aller au contenu
        </a>
        {children}
      </body>
    </html>
  );
}
