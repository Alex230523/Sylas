import "server-only";
import { ZodError, type z } from "zod";
import { AppError } from "@/lib/errors";
import { publicUrl } from "@/lib/env";
import { getLogger } from "./runtime";

/**
 * Outils communs à toutes les routes API de SYLAS (src/app/api/**).
 *
 * Une route ne contient pas de logique métier : elle vérifie la session
 * (src/server/session.ts), l'origine et l'entrée, appelle le cœur (src/lib),
 * puis répond. Les erreurs sortent toujours sous la forme { error: CODE }
 * sans détail interne ; le détail part dans le journal technique.
 */
export const noStore = { "Cache-Control": "private, no-store" } as const;

export function json(data: unknown, init: ResponseInit = {}): Response {
  return Response.json(data, { ...init, headers: { ...noStore, ...init.headers } });
}

export function failure(error: unknown): Response {
  if (error instanceof AppError) {
    // Le message d'une AppError est écrit pour Alex (« jeton d'installation incorrect ») ;
    // sans message explicite, seul le code part.
    const message = error.message !== error.code ? { message: error.message } : {};
    return json({ error: error.code, ...message }, { status: error.status });
  }
  if (error instanceof ZodError || error instanceof SyntaxError) return json({ error: "INVALID_INPUT" }, { status: 400 });
  getLogger().error("requête API en échec", { error });
  return json({ error: "UNAVAILABLE" }, { status: 503 });
}

/**
 * Protection CSRF des routes qui modifient quelque chose : la requête doit
 * venir de SYLAS lui-même (en-tête Origin = SYLAS_URL). Better Auth fait la
 * même vérification pour ses propres routes.
 */
export function assertSameOrigin(request: Request): void {
  if (request.headers.get("origin") !== publicUrl().origin) throw new AppError("INVALID_ORIGIN");
}

/** Lit un corps JSON borné en taille et le valide avec un schéma Zod. */
export async function readJson<T extends z.ZodType>(request: Request, schema: T, maxBytes = 64 * 1024): Promise<z.infer<T>> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new AppError("TOO_LARGE");
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) throw new AppError("TOO_LARGE");
  return schema.parse(text ? JSON.parse(text) : {});
}

/** Adresse IP (derrière Caddy) et navigateur, pour le journal d'audit. */
export function requestMeta(request: Request): { ipAddress: string | null; userAgent: string | null } {
  const forwarded = request.headers.get("x-forwarded-for");
  return {
    ipAddress: forwarded ? forwarded.split(",")[0]!.trim() : null,
    userAgent: request.headers.get("user-agent"),
  };
}
