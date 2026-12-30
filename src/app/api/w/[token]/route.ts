import { claimPublicWish, publicWishlist } from "@/domains/inventory/public-wishlist";
import { publicWishlistHtml, type PublicPageNotice } from "@/domains/inventory/public-wishlist-page";
import { AppError } from "@/lib/errors";
import { requestMeta } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getPool } from "@/server/runtime";

/**
 * La wishlist partagée par un lien, **sans session** (30/12/2026, ADR 0081). C'est la seule adresse de SYLAS pensée
 * pour être ouverte sur Internet : le jeton de l'adresse est le seul droit, la page est un HTML sans script qui ne
 * charge rien d'autre, et rien ici ne lit autre chose que la wishlist.
 *
 * GET  /api/w/:token — la page.
 * POST /api/w/:token — « Je le prends » (formulaire), puis retour à la page.
 *
 * Pas de vérification d'origine sur le POST : il n'y a ni session ni cookie à détourner, et le jeton est dans
 * l'adresse. Le débit est limité par adresse IP.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ token: string }> };
const NOTICES = new Set(["pris", "deja", "introuvable", "trop"]);

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  // Rien ne se charge, rien ne s'exécute : seulement le style en ligne et l'envoi du formulaire à cette adresse.
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

const notFound = () =>
  new Response(
    `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Lien introuvable</title></head><body><p>Ce lien n'existe pas ou n'est plus actif.</p></body></html>`,
    { status: 404, headers: HEADERS },
  );
const ipOf = (request: Request) => requestMeta(request).ipAddress ?? "local";

export async function GET(request: Request, { params }: Context) {
  const { token } = await params;
  // Un lien ne se devine pas (256 bits), mais on ne laisse pas essayer.
  if (!allowRequest(`wishlist-page:${ipOf(request)}`, 120, 10 * 60_000))
    return new Response("Trop de demandes.", { status: 429, headers: HEADERS });
  try {
    const wishes = await publicWishlist(getPool(), token);
    const asked = new URL(request.url).searchParams.get("n");
    const notice = asked && NOTICES.has(asked) ? (asked as PublicPageNotice) : null;
    return new Response(
      publicWishlistHtml({ owner: process.env.SYLAS_OWNER_NAME?.trim().slice(0, 40) || "Alex", action: `/api/w/${token}`, wishes, notice }),
      { headers: HEADERS },
    );
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") return notFound();
    return new Response("Indisponible pour l'instant.", { status: 503, headers: HEADERS });
  }
}

export async function POST(request: Request, { params }: Context) {
  const { token } = await params;
  const back = (notice: string) =>
    new Response(null, { status: 303, headers: { Location: `/api/w/${token}?n=${notice}`, "Cache-Control": "no-store" } });
  if (!allowRequest(`wishlist-claim:${ipOf(request)}`, 20, 10 * 60_000)) return back("trop");
  try {
    // Un formulaire de deux champs : au-delà de 2 Ko, ce n'est pas lui.
    if (Number(request.headers.get("content-length") ?? 0) > 2048) return back("introuvable");
    const form = await request.formData();
    await claimPublicWish(getPool(), token, { wishId: String(form.get("wishId") ?? ""), name: String(form.get("name") ?? "") });
    return back("pris");
  } catch (error) {
    if (error instanceof AppError && error.code === "CONFLICT") return back("deja");
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      // Lien mort : 404 ; envie disparue : retour à la liste.
      try {
        await publicWishlist(getPool(), token);
        return back("introuvable");
      } catch {
        return notFound();
      }
    }
    return back("introuvable");
  }
}
