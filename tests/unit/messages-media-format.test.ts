import { describe, expect, it } from "vitest";
import { autoMediaKeys, byteRange, linksOf, sniffMedia, tabOf } from "@/domains/messages/media-format";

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

describe("autoMediaKeys", () => {
  const MAX = 20 * 1024 * 1024;
  const entry = (id: string, media: { type: string; mime?: string; size?: number }[], files: number[] = [], deleted = false) => ({
    id,
    deleted,
    media,
    files: files.map((index) => ({ index })),
  });

  it("prend les photos et les vidéos, jamais un vocal ni un document", () => {
    const keys = autoMediaKeys(
      [
        entry("a", [{ type: "image" }, { type: "audio" }]),
        entry("b", [{ type: "file", mime: "application/pdf" }, { type: "video" }, { type: "file", mime: "image/png" }]),
      ],
      MAX,
    );
    expect([...keys].sort()).toEqual(["a:0", "b:1", "b:2"]);
  });

  it("laisse une pièce trop lourde, un message supprimé, et ce qui est déjà demandé ou en échec", () => {
    const keys = autoMediaKeys(
      [
        entry("a", [{ type: "image", size: MAX + 1 }]),
        entry("b", [{ type: "image" }], [], true),
        entry("c", [{ type: "image" }, { type: "image" }], [0]),
      ],
      MAX,
    );
    expect([...keys]).toEqual(["c:1"]);
  });

  it("s'arrête aux plus récentes : une pièce déjà demandée compte dans la limite", () => {
    const entries = Array.from({ length: 6 }, (_, n) => entry(`m${n}`, [{ type: "image" }], n === 5 ? [0] : []));
    expect([...autoMediaKeys(entries, MAX, 3)].sort()).toEqual(["m3:0", "m4:0"]);
    expect(autoMediaKeys(entries, MAX).size).toBe(5);
  });
});
