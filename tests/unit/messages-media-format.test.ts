import { describe, expect, it } from "vitest";
import { byteRange, linksOf, sniffMedia, tabOf } from "@/domains/messages/media-format";

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("Pièces des conversations (V7 12A)", () => {
  it("lit le type sur les octets, jamais sur ce qui est annoncé", () => {
    expect(sniffMedia(bytes([0xff, 0xd8, 0xff, 0xe0]), "file")).toEqual({ mime: "image/jpeg", kind: "image" });
    expect(sniffMedia(bytes("OggS", [0, 2]), "audio")).toEqual({ mime: "audio/ogg", kind: "audio" });
    expect(sniffMedia(bytes([0, 0, 0, 24], "ftypmp42"), "video")!.kind).toBe("video");
    expect(sniffMedia(bytes([0, 0, 0, 24], "ftypmp42"), "audio")!.mime).toBe("audio/mp4");
    expect(sniffMedia(bytes([0, 0, 0, 24], "ftypheic"), "image")!.mime).toBe("image/heic");
    // Une page ou un dessin SVG annoncé « image » ne s'affiche pas : il se télécharge.
    for (const danger of ["<html><script>", "<svg onload=x>", "%PDF-1.7", "MZ", ""]) expect(sniffMedia(bytes(danger), "image")).toBeNull();
  });

  it("sert un intervalle comme Safari le demande", () => {
    expect(byteRange("bytes=0-1", 100)).toEqual({ start: 0, end: 1 });
    expect(byteRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(byteRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(byteRange("bytes=0-999", 100)).toEqual({ start: 0, end: 99 });
    for (const bad of ["bytes=100-", "bytes=9-3"]) expect(byteRange(bad, 100)).toBe("invalid");
    for (const none of [null, "bytes=-", "bytes=0-1,5-6", "octets=1-2"]) expect(byteRange(none, 100)).toBeNull();
  });

  it("range chaque pièce dans son onglet, et trouve les liens", () => {
    expect(
      [{ type: "image" }, { type: "video" }, { type: "audio" }, { type: "file" }, { type: "file", mime: "image/png" }].map(tabOf),
    ).toEqual(["photos", "videos", "vocaux", "documents", "photos"]);
    expect(linksOf("Vois https://a.example.test/x et https://a.example.test/x, javascript:alert(1)")).toEqual(["https://a.example.test/x"]);
  });
});
