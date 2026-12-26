import { byteRange } from "@/domains/messages/media-format";

/**
 * Sert les octets d'une pièce de conversation. Le type vient des octets, jamais de la source ; ce qui n'est ni image, ni
 * son, ni vidéo se télécharge toujours, et rien ne s'exécute. Les intervalles servent au lecteur audio et vidéo de Safari.
 */
export function mediaResponse(request: Request, media: { bytes: Buffer; mime: string | null; name: string | null }): Response {
  const size = media.bytes.length;
  const download = !/^(image|audio|video)\//.test(media.mime ?? "") || new URL(request.url).searchParams.has("telecharger");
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
}
