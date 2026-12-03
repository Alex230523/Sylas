import { AppError } from "@/lib/errors";
import { findMapFile, MAX_WHOLE_FILE_BYTES, parseRange, readMapBytes } from "@/domains/travel/map-files";
import { mapDirectory } from "@/lib/env";
import { failure } from "@/server/http";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/carte/... — fichiers de la carte hors ligne posés sur le NAS
 * (SYLAS_MAP_DIR) : fond de carte PMTiles (lu par morceaux, en-tête Range),
 * polices et icônes. Session exigée : rien ne sort du NAS, rien n'est demandé à un tiers.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ chemin: string[] }> }) {
  try {
    await requireOwnerApi(request);
    const { chemin } = await params;
    const file = await findMapFile(
      mapDirectory(),
      chemin.map((s) => decodeURIComponent(s)),
    );
    if (!file) throw new AppError("NOT_FOUND", "fichier de carte introuvable : voir le runbook « carte sur le NAS »");
    const headers: Record<string, string> = {
      "Content-Type": file.contentType,
      "Accept-Ranges": "bytes",
      ETag: file.etag,
      "Last-Modified": file.modified.toUTCString(),
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    };
    const range = parseRange(request.headers.get("range"), file.size);
    if (range === "invalid") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${file.size}` } });
    if (range === null) {
      // Le fond de carte (plusieurs centaines de Mo) ne se lit que par morceaux.
      if (file.size > MAX_WHOLE_FILE_BYTES)
        return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${file.size}` } });
      const bytes = await readMapBytes(file, 0, file.size - 1);
      return new Response(new Uint8Array(bytes), { headers: { ...headers, "Content-Length": String(bytes.length) } });
    }
    const bytes = await readMapBytes(file, range.start, range.end);
    return new Response(new Uint8Array(bytes), {
      status: 206,
      headers: {
        ...headers,
        "Content-Length": String(bytes.length),
        "Content-Range": `bytes ${range.start}-${range.start + bytes.length - 1}/${file.size}`,
      },
    });
  } catch (error) {
    return failure(error);
  }
}
