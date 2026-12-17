import { AppError } from "@/lib/errors";
import { memoInputSchema, receiveMemo } from "@/domains/notes/memo";
import { authenticateCaptureToken } from "@/domains/tasks/capture";
import { failure, json, readJson } from "@/server/http";
import { allowRequest } from "@/server/rate-limit";
import { getPool } from "@/server/runtime";

/**
 * POST /api/capture/note — Raccourci iOS « Mémo pour SYLAS » (ADR 0032).
 *
 *   Authorization: Bearer sylas_cap_…   (jeton de portée « notes »)
 *   Corps JSON : { "texte": "…", "titre": "…" (facultatif), "nature": "note" (facultatif) }
 *
 * Lot 20 : `"nature": "note"` range une note partagée depuis Notes d'Apple
 * telle quelle (ni réunion, ni compte rendu). Sans elle, c'est un mémo dicté.
 *
 * L'iPhone a déjà transcrit la voix (dictée d'Apple) : seul le texte arrive.
 * Le jeton ne permet QUE de déposer un mémo : jamais de lire une note. Le
 * mémo est rattaché à la réunion qui vient d'avoir lieu ; le compte rendu de
 * Claude suit dans les minutes qui viennent (règle « Compte rendu de
 * réunion »). La réponse ne répète pas le texte.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
    const owner = token ? await authenticateCaptureToken(getPool(), token, "notes") : null;
    if (!owner) throw new AppError("UNAUTHENTICATED", "jeton absent, révoqué, ou sans la portée « Notes »");
    if (!allowRequest(`capture-note:${owner.id}`, 20, 60_000)) throw new AppError("RATE_LIMITED", "trop de mémos en une minute");
    const input = await readJson(request, memoInputSchema, 256 * 1024);
    const memo = await receiveMemo(getPool(), input, "owner");
    const message =
      memo.nature === "note"
        ? "Note rangée dans tes notes."
        : memo.eventTitle
          ? `Mémo rangé avec « ${memo.eventTitle} ». Compte rendu dans quelques minutes.`
          : "Mémo rangé dans tes notes.";
    return json({ ok: true, id: memo.id, message }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
