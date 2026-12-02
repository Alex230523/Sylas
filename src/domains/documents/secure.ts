import { decryptBytes, decryptField, encryptBytes, encryptField, type Keyring } from "../../lib/crypto/field-encryption";

/**
 * Chiffrement des documents (ADR 0007, ADR 0025). Chaque champ a son contexte,
 * lié à sa ligne : un fichier recopié sur un autre document ne se déchiffre pas.
 */
export const DOCUMENT_CONTEXT = {
  title: (id: string) => `document:${id}:title`,
  fileName: (id: string) => `document:${id}:file_name`,
  content: (id: string) => `document:${id}:content`,
  importTitle: (id: string) => `document-import:${id}:title`,
  importFileName: (id: string) => `document-import:${id}:file_name`,
  importContent: (id: string) => `document-import:${id}:content`,
} as const;

export function sealText(keyring: Keyring, value: string | null | undefined, context: string): string | null {
  return value ? encryptField(keyring, value, context) : null;
}

export function openText(keyring: Keyring, value: string | null, context: string): string | null {
  return value ? decryptField(keyring, value, context) : null;
}

export function sealFile(keyring: Keyring, bytes: Buffer, context: string): Buffer {
  return encryptBytes(keyring, bytes, context);
}

export function openFile(keyring: Keyring, payload: Buffer, context: string): Buffer {
  return decryptBytes(keyring, payload, context);
}
