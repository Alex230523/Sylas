import { NextResponse, type NextRequest } from "next/server";

/**
 * Proxy Next.js 16 (ex-« middleware ») : pose la politique de sécurité du
 * contenu (CSP) avec un nonce neuf à chaque page.
 *
 * Le nonce n'autorise QUE les scripts de SYLAS ; un script injecté (par
 * exemple dans le contenu d'un mail affiché au lot 2) ne s'exécutera pas.
 * L'authentification n'est PAS vérifiée ici : chaque page et chaque route
 * API le fait elle-même (src/server/session.ts), comme le recommande la
 * documentation de Next.js.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  // Derrière Caddy, Next reçoit du HTTP : le protocole d'origine arrive dans X-Forwarded-Proto.
  const https = request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  const policy = [
    "default-src 'self'",
    // 'unsafe-eval' uniquement en développement (outils de débogage de React).
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // Styles en ligne autorisés (barres de progression, couleur des contextes) ; aucun script.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages uniquement : pas les API, les fichiers statiques ni les préchargements.
      source: "/((?!api|_next/static|_next/image|favicon.ico|sw.js|carte/|icon|apple-touch-icon|manifest.webmanifest).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
