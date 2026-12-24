import { byteRange } from "@/domains/messages/media-format";
import { readMedia } from "@/domains/messages/medias";
import { AppError } from "@/lib/errors";
import { failure, uuidParam } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/messages/medias/:id[?telecharger] — une pièce déjà apportée. Le type vient des octets ; ce qui n'est ni image,
 * ni son, ni vidéo se télécharge toujours. Les intervalles servent au lecteur audio et vidéo (Safari les exige).
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const id = uuidParam((await params).id);
    const media = await readMedia(getPool(), getKeyring(), id);
    if (!media) throw new AppError("NOT_FOUND", "Cette pièce n'est plus dans SYLAS : redemande-la.");
    const size = media.bytes.length;
    const download = !media.mime || new URL(request.url).searchParams.has("telecharger");
    const name = (media.name ?? "piece-jointe").replace(/[\p{Cc}"\\/]+/gu, " ").trim() || "piece-jointe";
    const headers: Record<string, string> = {
      "Content-Type": media.mime ?? "application/octet-stream",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    };
    const range = byteRange(request.headers.get("range"), size);
    if (range === "invalid") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    const part = range ? media.bytes.subarray(range.start, range.end + 1) : media.bytes;
    return new Response(new Uint8Array(part), {
      status: range ? 206 : 200,
      headers: {
        ...headers,
        "Content-Length": String(part.length),
        ...(range ? { "Content-Range": `bytes ${range.start}-${range.end}/${size}` } : {}),
      },
    });
  } catch (error) {
    return failure(error);
  }
}
