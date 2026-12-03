import { open, stat } from "node:fs/promises";
import path from "node:path";

/**
 * Fichiers de la carte hors ligne (ADR 0030), posés sur le NAS dans le
 * dossier `SYLAS_MAP_DIR` (runbook carte-sur-le-nas.md) :
 *
 *   monde.pmtiles                         fond de carte (extrait Protomaps)
 *   fonts/<police>/<début>-<fin>.pbf      polices des étiquettes
 *   sprites/v4/<thème>[@2x].(json|png)    icônes du thème
 *
 * Seuls ces chemins sont servis : le nom demandé est vérifié par motif, puis
 * le chemin résolu doit rester DANS le dossier (pas de « ../ »). Le fond de
 * carte ne se lit que par morceaux (en-tête Range), comme le fait PMTiles.
 */
const PATTERNS: readonly { test: RegExp; contentType: string }[] = [
  { test: /^monde\.pmtiles$/, contentType: "application/vnd.pmtiles" },
  { test: /^fonts\/[A-Za-z0-9 ]{1,60}\/\d{1,5}-\d{1,5}\.pbf$/, contentType: "application/x-protobuf" },
  { test: /^sprites\/v4\/[a-z-]{1,30}(@2x)?\.json$/, contentType: "application/json" },
  { test: /^sprites\/v4\/[a-z-]{1,30}(@2x)?\.png$/, contentType: "image/png" },
];

export const BASE_MAP_FILE = "monde.pmtiles";
/** Plus grand morceau servi d'un coup (les répertoires de PMTiles font quelques Mo au plus). */
export const MAX_RANGE_BYTES = 16 * 1024 * 1024;
/** Un fichier lu en entier (police, icônes) ne dépasse pas cette taille. */
export const MAX_WHOLE_FILE_BYTES = 4 * 1024 * 1024;

export type MapFile = { absolutePath: string; relative: string; contentType: string; size: number; etag: string; modified: Date };

/** Chemin relatif autorisé (segments de l'adresse), ou null. */
export function mapFilePath(segments: readonly string[]): { relative: string; contentType: string } | null {
  if (!segments.length || segments.some((s) => !s || s === "." || s === ".." || s.includes("/") || s.includes("\\") || s.includes("\0")))
    return null;
  const relative = segments.join("/");
  const match = PATTERNS.find((p) => p.test.test(relative));
  return match ? { relative, contentType: match.contentType } : null;
}

export async function findMapFile(dir: string | undefined, segments: readonly string[]): Promise<MapFile | null> {
  if (!dir) return null;
  const allowed = mapFilePath(segments);
  if (!allowed) return null;
  const root = path.resolve(dir);
  const absolutePath = path.resolve(root, allowed.relative);
  if (!absolutePath.startsWith(root + path.sep)) return null;
  try {
    const info = await stat(absolutePath);
    if (!info.isFile()) return null;
    return {
      absolutePath,
      relative: allowed.relative,
      contentType: allowed.contentType,
      size: info.size,
      // L'ETag change quand le fichier change : PMTiles recharge alors son en-tête au lieu de mélanger deux versions.
      etag: `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`,
      modified: info.mtime,
    };
  } catch {
    return null;
  }
}

/**
 * En-tête Range d'un seul morceau (« bytes=0-16383 », « bytes=100- »,
 * « bytes=-500 »). `null` : pas d'en-tête ; `"invalid"` : réponse 416.
 */
export function parseRange(header: string | null, size: number): { start: number; end: number } | "invalid" | null {
  if (header === null) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === "" && match[2] === "")) return "invalid";
  let start: number;
  let end: number;
  if (match[1] === "") {
    const suffix = Number(match[2]);
    if (suffix === 0) return "invalid";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return "invalid";
  if (end - start + 1 > MAX_RANGE_BYTES) end = start + MAX_RANGE_BYTES - 1;
  return { start, end };
}

export async function readMapBytes(file: MapFile, start: number, end: number): Promise<Buffer> {
  const length = end - start + 1;
  const handle = await open(file.absolutePath, "r");
  try {
    const buffer = Buffer.alloc(length);
    let read = 0;
    while (read < length) {
      const { bytesRead } = await handle.read(buffer, read, length - read, start + read);
      if (!bytesRead) break;
      read += bytesRead;
    }
    return read === length ? buffer : buffer.subarray(0, read);
  } finally {
    await handle.close();
  }
}

export type BaseMapStatus = { installed: boolean; sizeBytes: number | null; fonts: boolean; sprites: boolean };

/** La carte est-elle posée sur le NAS ? (sinon la page montre la liste des lieux et le runbook). */
export async function baseMapStatus(dir: string | undefined): Promise<BaseMapStatus> {
  const map = await findMapFile(dir, [BASE_MAP_FILE]);
  const fonts = await findMapFile(dir, ["fonts", "Noto Sans Regular", "0-255.pbf"]);
  const sprites = await findMapFile(dir, ["sprites", "v4", "dark.json"]);
  return { installed: Boolean(map && fonts && sprites), sizeBytes: map?.size ?? null, fonts: Boolean(fonts), sprites: Boolean(sprites) };
}
