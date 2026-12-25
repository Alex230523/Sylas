import { inflateRawSync } from "node:zlib";
import { AppError } from "./errors";

/**
 * Lire quelques fichiers d'une archive ZIP (un classeur Excel en est une), sans dépendance. Les tailles annoncées ne sont
 * pas crues : chaque fichier est décompressé avec une limite, pour qu'un petit fichier piégé ne remplisse pas la mémoire.
 */
const MAX_ENTRY = 60 * 1024 * 1024;
const MAX_ENTRIES = 5000;
const broken = () => new AppError("INVALID_INPUT", "Ce fichier est abîmé ou n'est pas un classeur Excel (.xlsx).");

export class ZipReader {
  private readonly entries = new Map<string, { method: number; size: number; offset: number }>();
  private budget = MAX_ENTRY;

  constructor(private readonly bytes: Buffer) {
    // Fin de l'archive : dans les 65 557 derniers octets (22 octets et un commentaire).
    const from = Math.max(0, bytes.length - 65_557);
    const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (end < from || end + 22 > bytes.length) throw broken();
    const count = bytes.readUInt16LE(end + 10);
    let at = bytes.readUInt32LE(end + 16);
    if (count > MAX_ENTRIES || at >= bytes.length) throw broken();
    for (let i = 0; i < count; i++) {
      if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== 0x02014b50) throw broken();
      const [name, extra, comment] = [bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32)];
      this.entries.set(bytes.toString("utf8", at + 46, at + 46 + name), {
        method: bytes.readUInt16LE(at + 10),
        size: bytes.readUInt32LE(at + 20),
        offset: bytes.readUInt32LE(at + 42),
      });
      at += 46 + name + extra + comment;
    }
  }

  /** Le texte d'un fichier de l'archive ; null s'il n'y est pas. */
  text(name: string): string | null {
    const entry = this.entries.get(name);
    if (!entry) return null;
    const { bytes } = this;
    if (entry.offset + 30 > bytes.length || bytes.readUInt32LE(entry.offset) !== 0x04034b50) throw broken();
    const start = entry.offset + 30 + bytes.readUInt16LE(entry.offset + 26) + bytes.readUInt16LE(entry.offset + 28);
    if (start + entry.size > bytes.length) throw broken();
    const data = bytes.subarray(start, start + entry.size);
    let out: Buffer;
    try {
      if (entry.method === 0) out = data;
      else if (entry.method === 8) out = inflateRawSync(data, { maxOutputLength: Math.max(1, this.budget) });
      else throw broken();
    } catch (error) {
      if ((error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE")
        throw new AppError("TOO_LARGE", "Ce classeur est trop gros une fois ouvert.");
      throw broken();
    }
    this.budget -= out.length;
    return out.toString("utf8");
  }
}
