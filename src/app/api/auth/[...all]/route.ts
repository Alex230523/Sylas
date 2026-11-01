import { getAuth } from "@/server/runtime";

/**
 * Toutes les routes de Better Auth (/api/auth/*) : connexion par passkey,
 * mot de passe + TOTP, gestion des passkeys et des sessions. La configuration
 * vit dans src/lib/auth/config.ts. L'instance est créée à la première requête
 * (et non à l'import) pour que `next build` n'exige pas les secrets.
 */
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return getAuth().handler(request);
}

export function POST(request: Request) {
  return getAuth().handler(request);
}
