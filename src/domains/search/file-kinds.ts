/** Règles pures de la recherche de fichiers (Communication V7, MSG9, étape 12B), partagées par le cœur et l'écran. */
export const FILE_KINDS = { pdf: "PDF", image: "Images", video: "Vidéos", audio: "Sons et vocaux", document: "Autres documents" } as const;
export type FileKind = keyof typeof FILE_KINDS;
export const FILE_KIND_IDS = Object.keys(FILE_KINDS) as [FileKind, ...FileKind[]];

const EXTENSIONS: Partial<Record<string, FileKind>> = {
  pdf: "pdf",
  ...Object.fromEntries(["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "svg", "avif", "tiff"].map((e) => [e, "image" as const])),
  ...Object.fromEntries(["mp4", "mov", "webm", "mkv", "avi", "m4v"].map((e) => [e, "video" as const])),
  ...Object.fromEntries(["mp3", "m4a", "ogg", "opus", "wav", "aac"].map((e) => [e, "audio" as const])),
};

/** Le genre d'un fichier : ce que la source annonce, précisé par l'extension quand elle dit seulement « fichier ». */
export function fileKind(mime: string | null | undefined, name: string, hint?: string): FileKind {
  const type = (mime ?? "").toLowerCase();
  if (type.startsWith("application/pdf")) return "pdf";
  const family = type.split("/")[0]!;
  if (family === "image" || family === "video" || family === "audio") return family;
  if (hint === "image" || hint === "video" || hint === "audio") return hint;
  return EXTENSIONS[/\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toLowerCase() ?? ""] ?? "document";
}

export const foldText = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Deux références du même fichier : même nom (aux séparateurs près) ET même taille connue. Le nom seul ne suffit jamais :
 * deux « facture.pdf » sont deux factures. Sans nom ou sans taille, chaque référence reste seule.
 */
export function sameFileKey(name: string | null, size: number | null): string | null {
  if (!name || !size) return null;
  const base = foldText(name)
    .replace(/\.[a-z0-9]{1,5}$/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return base ? `${base}|${size}` : null;
}
