import type { Metadata, Viewport } from "next";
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
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: "SYLAS", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#0a0a0c",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={fontClass}>
      <body>
        <a className="skip" href="#main">
          Aller au contenu
        </a>
        {children}
      </body>
    </html>
  );
}
