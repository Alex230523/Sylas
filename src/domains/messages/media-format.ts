/**
 * Le type d'un fichier reçu, lu sur ses premiers octets (V7 MSG9, étape 12A). Fichier pur. Seuls une image, un son ou une
 * vidéo connus s'affichent dans SYLAS ; tout le reste se télécharge, quoi que la source annonce.
 */
export type MediaKind = "image" | "audio" | "video";
export type MediaType = { mime: string; kind: MediaKind };

const text = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

export function sniffMedia(bytes: Uint8Array, declared: string): MediaType | null {
  const sound = declared === "audio";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", kind: "image" };
  if (bytes[0] === 0x89 && text(bytes, 1, 4) === "PNG") return { mime: "image/png", kind: "image" };
  if (/^GIF8[79]a$/.test(text(bytes, 0, 6))) return { mime: "image/gif", kind: "image" };
  if (text(bytes, 0, 4) === "RIFF") {
    const form = text(bytes, 8, 12);
    return form === "WEBP" ? { mime: "image/webp", kind: "image" } : form === "WAVE" ? { mime: "audio/wav", kind: "audio" } : null;
  }
  if (text(bytes, 0, 4) === "OggS") return { mime: "audio/ogg", kind: "audio" };
  if (text(bytes, 4, 8) === "ftyp") {
    const brand = text(bytes, 8, 12);
    if (/^(heic|heix|hevc|mif1|msf1)$/.test(brand)) return { mime: "image/heic", kind: "image" };
    if (brand === "avif") return { mime: "image/avif", kind: "image" };
    if (/^M4[AB] $/.test(brand) || sound) return { mime: "audio/mp4", kind: "audio" };
    return { mime: brand === "qt  " ? "video/quicktime" : "video/mp4", kind: "video" };
  }
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3)
    return sound ? { mime: "audio/webm", kind: "audio" } : { mime: "video/webm", kind: "video" };
  if (text(bytes, 0, 3) === "ID3" || (bytes[0] === 0xff && [0xfb, 0xf3, 0xf2].includes(bytes[1]!)))
    return { mime: "audio/mpeg", kind: "audio" };
  if (bytes[0] === 0xff && (bytes[1] === 0xf1 || bytes[1] === 0xf9)) return { mime: "audio/aac", kind: "audio" };
  return null;
}

/** Un seul intervalle « bytes=a-b » ; Safari n'ouvre un son ou une vidéo que s'il est respecté. `null` : tout le fichier. */
export function byteRange(header: string | null, size: number): { start: number; end: number } | "invalid" | null {
  const m = /^bytes=(\d{0,12})-(\d{0,12})$/.exec(header?.trim() ?? "");
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? "invalid" : { start, end };
}

export const GALLERY_TABS = ["photos", "videos", "documents", "liens", "vocaux"] as const;
export type GalleryTab = (typeof GALLERY_TABS)[number];

/** L'onglet d'une pièce : son type, précisé par le format annoncé quand la source dit seulement « fichier ». */
export function tabOf(media: { type: string; mime?: string }): GalleryTab {
  const type = media.type === "file" || media.type === "other" ? (media.mime?.split("/")[0] ?? "") : media.type;
  return type === "image" ? "photos" : type === "video" ? "videos" : type === "audio" ? "vocaux" : "documents";
}

/** Les adresses d'un message, une fois chacune, sans la ponctuation qui les suit dans une phrase. */
export const linksOf = (body: string): string[] => [
  ...new Set((body.match(/https?:\/\/[^\s<>"]+/g) ?? []).map((url) => url.replace(/[.,;:!?)\]]{1,5}$/, ""))),
];

/** Au-delà, SYLAS ne prend pas le fichier : il s'ouvre dans l'application. */
export const MEDIA_MAX_BYTES = 20 * 1024 * 1024;

/** Combien de photos et de vidéos une conversation ouverte demande d'elle-même : les plus récentes seulement. */
export const AUTO_MEDIA_LIMIT = 10;

/**
 * Les pièces qu'une conversation ouverte demande sans attendre un appui (1er janvier 2027) : ses dernières photos et
 * vidéos, jamais un document ni un vocal, jamais une pièce trop lourde, déjà demandée ou en échec. Le reste garde
 * son bouton. Rend des clés « message:rang ».
 */
export function autoMediaKeys(
  entries: readonly {
    id: string;
    deleted: boolean;
    media: readonly { type: string; mime?: string; size?: number }[];
    files: readonly { index: number }[];
  }[],
  maxBytes: number,
  limit = AUTO_MEDIA_LIMIT,
): Set<string> {
  const keys: string[] = [];
  for (let e = entries.length - 1; e >= 0 && keys.length < limit; e--) {
    const entry = entries[e]!;
    if (entry.deleted) continue;
    for (let i = entry.media.length - 1; i >= 0 && keys.length < limit; i--) {
      const media = entry.media[i]!;
      const tab = tabOf(media);
      if (tab !== "photos" && tab !== "videos") continue;
      // Une pièce déjà demandée compte dans la limite : dix pièces récentes en tout, pas dix de plus à chaque ouverture.
      if (entry.files.some((f) => f.index === i)) {
        keys.push("");
        continue;
      }
      if ((media.size ?? 0) > maxBytes) continue;
      keys.push(`${entry.id}:${i}`);
    }
  }
  return new Set(keys.filter(Boolean));
}
