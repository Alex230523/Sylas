import { describe, expect, it } from "vitest";
import { fileEcho, outFileName } from "@/domains/messages/outgoing-files";

describe("Fichier joint à une réponse (MSG9, 18B)", () => {
  it("garde un nom simple : ni chemin, ni caractère caché, ni nom sans fin", () => {
    expect(outFileName("C:\\Users\\alex\\plan du site.pdf")).toBe("plan du site.pdf");
    expect(outFileName("../../etc/passwd")).toBe("passwd");
    // Le caractère U+202E ferait lire « fdp.exe » à l'envers.
    expect(outFileName("facture\u202Efdp.exe")).toBe("facture fdp.exe");
    expect(outFileName("a\r\nb.txt")).toBe("a b.txt");
    expect(outFileName("   ")).toBe("fichier");
    const long = outFileName(`${"é".repeat(300)}.docx`);
    expect([...long]).toHaveLength(120);
    expect(long.endsWith(".docx")).toBe(true);
  });

  it("reconnaît l'écho d'un envoi seulement sur une preuve ; sinon Alex tranche", () => {
    const photo = { text: "", name: "gilets.jpg", size: 1000, mime: "image/jpeg" };
    const media = (extra: object) => ({ text: "", media: [{ type: "image", ...extra }] });
    expect(fileEcho(media({ size: 1000 }), photo)).toBe("sure");
    expect(fileEcho(media({ name: "Gilets.JPG", size: 640 }), photo)).toBe("sure");
    // Recompressée et renommée : peut-être elle, peut-être une autre photo envoyée du téléphone.
    expect(fileEcho(media({ size: 640 }), photo)).toBe("possible");
    expect(fileEcho({ ...media({ size: 640 }), text: "Voilà" }, { ...photo, text: "Voilà" })).toBe("sure");
    expect(fileEcho({ text: "", media: [{ type: "audio" }] }, photo)).toBeNull();
    // Un texte seul n'est jamais l'écho d'un fichier, même mot pour mot.
    expect(fileEcho({ text: "Voilà", media: [] }, { ...photo, text: "Voilà" })).toBeNull();
    expect(fileEcho({ text: "", media: [{ type: "file" }] }, { text: "", name: "a.pdf", size: 5, mime: "application/pdf" })).toBe(
      "possible",
    );
  });
});
