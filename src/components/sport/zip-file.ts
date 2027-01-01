/**
 * Ouvrir un `.zip` dans le navigateur sans le charger en mémoire (31/12/2026, archive Strava) : on lit la table
 * des fichiers à la fin, puis seulement les fichiers demandés, par tranches du `File`. Sans dépendance ;
 * la décompression est celle du navigateur (`DecompressionStream`). Les grandes archives (ZIP64) sont lues.
 */
export type ZipEntry = { name: string; method: number; compressedSize: number; size: number; offset: number };

const MAX_DIRECTORY = 64 * 1024 * 1024;
const broken = () => new Error("Ce fichier n'est pas une archive .zip lisible.");
const view = async (file: Blob, from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
const big = (v: DataView, at: number) => Number(v.getBigUint64(at, true));

export async function readZipDirectory(file: Blob): Promise<ZipEntry[]> {
  // La fin de l'archive : 22 octets, un commentaire éventuel, et 20 octets de repère ZIP64 juste avant.
  const tailFrom = Math.max(0, file.size - 65_577);
  const tail = await view(file, tailFrom, file.size);
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i -= 1) {
    if (tail.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw broken();
  let count = tail.getUint16(end + 10, true);
  let size = tail.getUint32(end + 12, true);
  let offset = tail.getUint32(end + 16, true);
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
    if (end < 20 || tail.getUint32(end - 20, true) !== 0x07064b50) throw broken();
    const at = big(tail, end - 12);
    const wide = await view(file, at, at + 56);
    if (wide.byteLength < 56 || wide.getUint32(0, true) !== 0x06064b50) throw broken();
    count = big(wide, 32);
    size = big(wide, 40);
    offset = big(wide, 48);
  }
  if (size > MAX_DIRECTORY || offset + size > file.size) throw broken();
  const dir = await view(file, offset, offset + size);
  const text = new TextDecoder();
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count; i += 1) {
    if (at + 46 > dir.byteLength || dir.getUint32(at, true) !== 0x02014b50) throw broken();
    const [nameLength, extraLength, commentLength] = [
      dir.getUint16(at + 28, true),
      dir.getUint16(at + 30, true),
      dir.getUint16(at + 32, true),
    ];
    const entry: ZipEntry = {
      name: text.decode(new Uint8Array(dir.buffer, dir.byteOffset + at + 46, nameLength)),
      method: dir.getUint16(at + 10, true),
      compressedSize: dir.getUint32(at + 20, true),
      size: dir.getUint32(at + 24, true),
      offset: dir.getUint32(at + 42, true),
    };
    // ZIP64 : les valeurs trop grandes pour 32 bits sont dans le champ supplémentaire 0x0001, dans cet ordre.
    let extra = at + 46 + nameLength;
    const extraEnd = extra + extraLength;
    while (extra + 4 <= extraEnd) {
      const [id, length] = [dir.getUint16(extra, true), dir.getUint16(extra + 2, true)];
      if (id === 0x0001) {
        let p = extra + 4;
        for (const key of ["size", "compressedSize", "offset"] as const) {
          if (entry[key] === 0xffffffff && p + 8 <= extra + 4 + length) {
            entry[key] = big(dir, p);
            p += 8;
          }
        }
      }
      extra += 4 + length;
    }
    entries.push(entry);
    at = extraEnd + commentLength;
  }
  return entries;
}

/** Le contenu d'un fichier de l'archive. `maxBytes` borne ce qui est décompressé : la taille annoncée n'est pas crue. */
export async function readZipEntry(file: Blob, entry: ZipEntry, maxBytes: number): Promise<Uint8Array> {
  if (entry.size > maxBytes || entry.compressedSize > maxBytes) throw new Error("fichier trop lourd");
  const head = await view(file, entry.offset, entry.offset + 30);
  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw broken();
  const from = entry.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const raw = file.slice(from, from + entry.compressedSize);
  if (entry.method === 0) return new Uint8Array(await raw.arrayBuffer());
  if (entry.method !== 8) throw new Error("compression non reconnue");
  const reader = raw.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("fichier trop lourd");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

/**
 * Le contenu d'un GROS fichier de l'archive, en flux (01/01/2027, `export.xml` de l'app Santé : plusieurs
 * centaines de Mo) : rien n'est gardé en mémoire, l'appelant lit morceau par morceau.
 */
export async function streamZipEntry(file: Blob, entry: ZipEntry): Promise<ReadableStream<Uint8Array>> {
  const head = await view(file, entry.offset, entry.offset + 30);
  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw broken();
  const from = entry.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const raw = file.slice(from, from + entry.compressedSize).stream();
  if (entry.method === 0) return raw;
  if (entry.method !== 8) throw new Error("compression non reconnue");
  return raw.pipeThrough(new DecompressionStream("deflate-raw"));
}
