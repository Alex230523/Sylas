import type { MetadataRoute } from "next";

/**
 * Manifeste PWA : SYLAS s'installe sur l'écran d'accueil de l'iPhone
 * (Safari › Partager › Sur l'écran d'accueil). C'est indispensable pour
 * recevoir les notifications push sur iOS.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SYLAS",
    short_name: "SYLAS",
    description: "Système personnel d'Alex",
    lang: "fr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0a0a0c",
    theme_color: "#0a0a0c",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
