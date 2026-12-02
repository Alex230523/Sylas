import { AppError } from "@/lib/errors";
import { getMailDetail } from "@/domains/mail/inbox";
import { mailDocument, sanitizeMailHtml } from "@/domains/mail/html";
import { failure } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/mails/:id/html[?images=1] — le corps HTML d'un mail, NETTOYÉ
 * (sanitize-html : ni script, ni formulaire, ni style externe), affiché
 * dans une iframe « sandbox » sans scripts ni origine (ADR 0018). Images
 * distantes bloquées par défaut (pixels espions) ; ?images=1 les autorise
 * pour ce mail, à la demande d'Alex.
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const { id } = await params;
    const mail = await getMailDetail(getPool(), id);
    if (!mail?.bodyHtml) throw new AppError("NOT_FOUND");
    const allowRemoteImages = new URL(request.url).searchParams.get("images") === "1";
    const images = allowRemoteImages ? "data: https:" : "data:";
    return new Response(mailDocument(sanitizeMailHtml(mail.bodyHtml), { allowRemoteImages }), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        // Même règle que dans le document, plus « sandbox » : origine unique, aucun script.
        "Content-Security-Policy": `sandbox; default-src 'none'; img-src ${images}; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'`,
        "X-Frame-Options": "SAMEORIGIN",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
