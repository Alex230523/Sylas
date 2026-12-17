import "server-only";
import { ZodError, z } from "zod";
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
// Les messages d'erreur de validation partent vers l'écran d'Alex : en français.
z.config(z.locales.fr());

/** La première raison d'un refus de validation, lisible (« date invalide… (champ secretExpiresOn) »). */
function invalidInputMessage(error: ZodError): string | undefined {
  const issue = error.issues[0];
  if (!issue) return undefined;
  const field = issue.path.filter((p) => typeof p === "string" || typeof p === "number").join(".");
  return `${issue.message.slice(0, 200)}${field ? ` (champ ${field})` : ""}`;
}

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
  if (error instanceof ZodError) {
    const message = invalidInputMessage(error);
    return json({ error: "INVALID_INPUT", ...(message ? { message } : {}) }, { status: 400 });
  }
  if (error instanceof SyntaxError) return json({ error: "INVALID_INPUT", message: "données illisibles (JSON invalide)" }, { status: 400 });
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

export type Upload = { file: { name: string; bytes: Buffer } | null; fields: Record<string, string> };

/**
 * Lit un envoi de fichier, borné en taille PENDANT la lecture (un corps sans
 * Content-Length ne peut pas remplir la mémoire) : formulaire « multipart »
 * (navigateur, Raccourci « Formulaire »), ou fichier brut (Raccourci « Fichier »).
 * Le type annoncé n'est pas cru : le cœur vérifie les octets.
 */
export async function readUpload(request: Request, maxBytes: number): Promise<Upload> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new AppError("TOO_LARGE");
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = request.body?.getReader();
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel();
        throw new AppError("TOO_LARGE");
      }
      chunks.push(value);
    }
  }
  const body = Buffer.concat(chunks);
  const type = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data/i.test(type)) return { file: body.length ? { name: "", bytes: body } : null, fields: {} };
  const form = await new Response(body, { headers: { "content-type": type } }).formData();
  const upload: Upload = { file: null, fields: {} };
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") upload.fields[key] = value.slice(0, 2000);
    else if (!upload.file) upload.file = { name: value.name || "", bytes: Buffer.from(await value.arrayBuffer()) };
  }
  return upload;
}

/** Identifiant d'une adresse (/…/:id) : un identifiant mal formé vaut « introuvable », pas une erreur de base. */
export function uuidParam(value: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new AppError("NOT_FOUND", "introuvable");
  return value;
}
