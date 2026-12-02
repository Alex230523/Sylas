import { describe, expect, it } from "vitest";
import {
  categoryFromPaperlessType,
  documentItemTitle,
  expiryLabel,
  expiryState,
  formatSize,
  isImportableAttachment,
  MAX_FILE_BYTES,
  MEDICAL_TITLE,
  safeFileName,
  sniffFileType,
  storageFor,
  titleFromFileName,
} from "@/domains/documents/format";

/** Règles pures du module Documents (ADR 0025). */
const bytes = (...values: (number | string)[]) =>
  Buffer.concat(values.map((v) => (typeof v === "string" ? Buffer.from(v, "latin1") : Buffer.from([v]))));

describe("type réel d'un fichier", () => {
  it("reconnaît PDF, JPEG, PNG, WebP et HEIC à leurs premiers octets", () => {
    expect(sniffFileType(bytes("%PDF-1.7\n"))).toBe("application/pdf");
    expect(sniffFileType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffFileType(bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("image/png");
    expect(sniffFileType(bytes("RIFF", 0, 0, 0, 0, "WEBPVP8 "))).toBe("image/webp");
    expect(sniffFileType(bytes(0, 0, 0, 0x18, "ftypheic", 0))).toBe("image/heic");
  });

  it("refuse ce qui n'en est pas un, quel que soit le nom ou le type annoncé", () => {
    expect(sniffFileType(bytes("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffFileType(bytes("PK", 3, 4))).toBeNull();
    expect(sniffFileType(bytes("%PD"))).toBeNull();
    expect(sniffFileType(new Uint8Array())).toBeNull();
  });
});

describe("noms et titres", () => {
  it("donne un nom de fichier sûr, avec l'extension du type réel", () => {
    expect(safeFileName("Facture Novembre.pdf", "application/pdf")).toBe("Facture Novembre.pdf");
    expect(safeFileName('../../etc/"passwd".exe', "application/pdf")).toBe("etc passwd.pdf");
    expect(safeFileName("photo.jpeg", "image/heic")).toBe("photo.heic");
    expect(safeFileName("", "image/png")).toBe("document.png");
    expect(safeFileName(".htaccess", "application/pdf")).toBe("htaccess.pdf");
  });

  it("propose un titre lisible à partir du nom de fichier", () => {
    expect(titleFromFileName("Facture_2026-11_Proximus.pdf")).toBe("Facture 2026-11 Proximus");
    expect(titleFromFileName(".pdf")).toBe("Document");
  });

  it("cache le titre d'un document de santé derrière un titre générique", () => {
    expect(documentItemTitle("Résultats d'analyse", "sante")).toBe(MEDICAL_TITLE);
    expect(documentItemTitle("Passeport", "identite")).toBe("Passeport");
  });

  it("écrit une taille à la belge", () => {
    expect(formatSize(340 * 1024)).toBe("340 ko");
    expect(formatSize(1.25 * 1024 * 1024)).toBe("1,3 Mo");
    expect(formatSize(10)).toBe("1 ko");
  });
});

describe("rangement", () => {
  it("garde identité et santé dans le coffre, et le reste dans Paperless s'il est branché", () => {
    expect(storageFor("identite", true)).toBe("vault");
    expect(storageFor("sante", true)).toBe("vault");
    expect(storageFor("facture", true)).toBe("paperless");
    expect(storageFor("facture", false)).toBe("vault");
  });

  it("devine une catégorie depuis le type d'un document Paperless", () => {
    expect(categoryFromPaperlessType("Facture")).toBe("facture");
    expect(categoryFromPaperlessType("Invoice")).toBe("facture");
    expect(categoryFromPaperlessType("Reçu")).toBe("facture");
    expect(categoryFromPaperlessType("Contrat de bail")).toBe("contrat");
    expect(categoryFromPaperlessType("Garantie")).toBe("garantie");
    expect(categoryFromPaperlessType("Courrier")).toBe("administratif");
    expect(categoryFromPaperlessType(null)).toBe("autre");
  });

  it("trie les pièces jointes avant de les télécharger", () => {
    const pdf = { mimeType: "application/pdf", filename: "facture.pdf", size: 120_000 };
    expect(isImportableAttachment(pdf)).toBe(true);
    expect(isImportableAttachment({ ...pdf, mimeType: "application/octet-stream" })).toBe(true);
    expect(isImportableAttachment({ ...pdf, mimeType: "application/octet-stream", filename: "facture.docx" })).toBe(false);
    expect(isImportableAttachment({ ...pdf, mimeType: "image/jpg; name=x.jpg", filename: "x.jpg" })).toBe(true);
    expect(isImportableAttachment({ ...pdf, inline: true })).toBe(false);
    expect(isImportableAttachment({ ...pdf, size: MAX_FILE_BYTES + 1 })).toBe(false);
    expect(isImportableAttachment({ mimeType: "text/html", filename: "page.html", size: 10 })).toBe(false);
  });
});

describe("expiration", () => {
  it("distingue expiré, à renouveler et tranquille", () => {
    expect(expiryState(null, 30, "2026-12-03")).toBeNull();
    expect(expiryState("2026-12-02", 30, "2026-12-03")).toBe("expired");
    expect(expiryState("2026-12-03", 30, "2026-12-03")).toBe("soon");
    expect(expiryState("2027-01-02", 30, "2026-12-03")).toBe("soon");
    expect(expiryState("2027-01-03", 30, "2026-12-03")).toBe("ok");
  });

  it("le dit en français", () => {
    expect(expiryLabel("2026-12-03", "2026-12-03")).toBe("expire aujourd'hui");
    expect(expiryLabel("2026-12-04", "2026-12-03")).toBe("expire dans 1 jour");
    expect(expiryLabel("2026-12-15", "2026-12-03")).toBe("expire dans 12 jours");
    expect(expiryLabel("2026-12-02", "2026-12-03")).toBe("expiré depuis 1 jour");
    expect(expiryLabel("2026-11-30", "2026-12-03")).toBe("expiré depuis 3 jours");
  });
});
