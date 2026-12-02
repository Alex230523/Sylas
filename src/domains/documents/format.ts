import { addDays, daysBetween } from "../../lib/time";

/**
 * Règles pures du module Documents (ADR 0025), partagées par le cœur et
 * l'interface.
 */
export const CATEGORIES = {
  identite: "Papiers d'identité",
  sante: "Santé",
  administratif: "Administratif",
  facture: "Facture",
  contrat: "Contrat",
  garantie: "Garantie",
  autre: "Autre",
} as const;
export type Category = keyof typeof CATEGORIES;
export const CATEGORY_IDS = Object.keys(CATEGORIES) as [Category, ...Category[]];

/** Catégories qui ne vont JAMAIS dans Paperless : le coffre chiffré seulement. */
export const VAULT_ONLY: readonly Category[] = ["identite", "sante"];
/** Catégories qu'un Raccourci (photo d'un ticket, d'une garantie) peut envoyer. */
export const CAPTURE_CATEGORIES = ["facture", "garantie", "contrat", "administratif", "autre"] as const satisfies readonly Category[];

export type Storage = "vault" | "paperless";

/** Rangement d'un document : le coffre pour ce qui est sensible, Paperless sinon (s'il est branché). */
export function storageFor(category: Category, paperlessConnected: boolean): Storage {
  return VAULT_ONLY.includes(category) || !paperlessConnected ? "vault" : "paperless";
}

/** Titre de l'élément : générique pour un document de santé (son vrai titre est chiffré). */
export const MEDICAL_TITLE = "Document médical";
export function documentItemTitle(title: string, category: Category): string {
  return category === "sante" ? MEDICAL_TITLE : title.slice(0, 500);
}

// ── Fichiers ──────────────────────────────────────────────────────────────

/** 20 Mo : une pièce d'identité scannée, un contrat de 40 pages ; pas une vidéo. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export const FILE_TYPES = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
} as const;
export type FileType = keyof typeof FILE_TYPES;

/**
 * Type RÉEL d'un fichier, d'après ses premiers octets. Le type annoncé (par le
 * navigateur, la pièce jointe d'un mail) n'est jamais cru : un « .pdf » qui
 * contient du HTML serait servi tel quel et exécuté.
 */
export function sniffFileType(bytes: Uint8Array): FileType | null {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes.length >= 5 && ascii(0, 5) === "%PDF-") return "application/pdf";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  // HEIC (photos d'iPhone) : boîte « ftyp » suivie d'une marque HEIF.
  if (bytes.length >= 12 && ascii(4, 8) === "ftyp" && ["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1"].includes(ascii(8, 12))) {
    return "image/heic";
  }
  return null;
}

/**
 * Une pièce jointe de mail peut-elle être rangée ? Premier tri d'après ce que
 * le mail annonce (type, nom, taille) ; le vrai contrôle se fait sur les
 * octets, une fois le fichier téléchargé (sniffFileType).
 */
export function isImportableAttachment(attachment: { mimeType: string; filename: string; size: number; inline?: boolean }): boolean {
  if (attachment.inline || attachment.size > MAX_FILE_BYTES) return false;
  const type = attachment.mimeType.toLowerCase().split(";")[0]!.trim();
  if (type in FILE_TYPES || type === "image/jpg" || type === "image/heif") return true;
  return type === "application/octet-stream" && /\.(pdf|jpe?g|png|webp|heic)$/i.test(attachment.filename);
}

/** Nom de fichier sûr pour un en-tête Content-Disposition (extension d'après le type réel). */
export function safeFileName(name: string, type: FileType): string {
  const extension = FILE_TYPES[type];
  const base =
    name
      .replace(/\.[a-z0-9]{1,5}$/i, "")
      .normalize("NFC")
      .replace(/[\p{Cc}\\/:*?"<>|]+/gu, " ")
      .replace(/\s+/g, " ")
      // Pas de fichier « caché » (.nom) ni de chemin relatif une fois téléchargé.
      .replace(/^[.\s]+/, "")
      .trim()
      .slice(0, 120) || "document";
  return `${base}.${extension}`;
}

/** Titre proposé à partir d'un nom de fichier (« Facture_2026-11.pdf » → « Facture 2026-11 »). */
export function titleFromFileName(name: string): string {
  return (
    name
      .replace(/\.[a-z0-9]{1,5}$/i, "")
      .replace(/[_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200) || "Document"
  );
}

/** « 1,2 Mo », « 340 ko ». */
export function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} Mo`;
  return `${Math.max(1, Math.round(bytes / 1024))} ko`;
}

// ── Expiration ────────────────────────────────────────────────────────────

export type ExpiryState = "expired" | "soon" | "ok";

/** Où en est un document qui expire : expiré, bientôt (dans le délai de rappel), ou tranquille. */
export function expiryState(expiresOn: string | null, remindDays: number, today: string): ExpiryState | null {
  if (!expiresOn) return null;
  if (expiresOn < today) return "expired";
  return expiresOn <= addDays(today, remindDays) ? "soon" : "ok";
}

/** « expire dans 12 jours », « expiré depuis 3 jours », « expire aujourd'hui ». */
export function expiryLabel(expiresOn: string, today: string): string {
  const days = daysBetween(today, expiresOn);
  if (days === 0) return "expire aujourd'hui";
  if (days < 0) return `expiré depuis ${-days} jour${days === -1 ? "" : "s"}`;
  return `expire dans ${days} jour${days === 1 ? "" : "s"}`;
}

// ── Paperless ─────────────────────────────────────────────────────────────

/**
 * Catégorie SYLAS d'un document créé directement dans Paperless, d'après le
 * nom de son type (« Facture », « Invoice », « Contrat »…). Alex peut la
 * changer dans SYLAS : la synchronisation ne l'écrase plus ensuite.
 */
export function categoryFromPaperlessType(name: string | null): Category {
  const plain = (name ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/factur|invoice|rechnung|ticket|recu|receipt|quittance/.test(plain)) return "facture";
  if (/contrat|contract|bail|vertrag/.test(plain)) return "contrat";
  if (/garantie|warrant/.test(plain)) return "garantie";
  return plain ? "administratif" : "autre";
}
