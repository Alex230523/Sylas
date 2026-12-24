import { describe, expect, it } from "vitest";
import { sniffImage } from "@/domains/inventory/format";
import { inlinePhoto, patchVCard } from "@/domains/crm/vcard";

/** Étape 14B : lire la photo d'une vCard. Image d'un pixel, fiche fictive. */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const card = (line: string) => `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Lou Fictive\r\nN:Fictive;Lou;;;\r\n${line}\r\nEND:VCARD\r\n`;
const folded = `PHOTO;ENCODING=b;TYPE=PNG:${PNG.slice(0, 40)}\r\n ${PNG.slice(40)}`;

describe("photo d'une vCard", () => {
  it("base64 replié (3.0), « data: » (4.0), groupe et casse d'Apple", () => {
    for (const line of [
      folded,
      `PHOTO:data:image/png;base64,${PNG}`,
      `item1.photo;type=PNG;encoding=BASE64;X-ABCROP-RECTANGLE=ABClipRect_1&0&0&1&1&x:${PNG}`,
    ])
      expect(sniffImage(inlinePhoto(card(line))!)).toBe("image/png");
  });

  it("une adresse, un contenu illisible ou rien : pas de photo, rien n'est téléchargé", () => {
    for (const line of [
      "PHOTO;VALUE=uri:https://photos.example.test/lou.jpg",
      "PHOTO;ENCODING=b:pas du base64 !",
      "PHOTO;ENCODING=b:",
      "NOTE:PHOTO de groupe",
    ])
      expect(inlinePhoto(card(line))).toBeNull();
  });

  it("modifier la fiche garde la photo d'iCloud intacte", () => {
    const next = patchVCard(card(folded), { jobTitle: "Trésorière" });
    expect(inlinePhoto(next)!.equals(Buffer.from(PNG, "base64"))).toBe(true);
  });
});
