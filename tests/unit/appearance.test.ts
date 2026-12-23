import { describe, expect, it } from "vitest";
import { checkWallpaper, MAX_WALLPAPER_BYTES, surfaceOpacity } from "@/domains/appearance/appearance";
import { initials } from "@/components/hud";
import { clampWidth, formatOf } from "@/components/split-pane";

describe("surfaceOpacity", () => {
  it("donne le verre de la maquette Givre à 36 % : cartes 64, liste 75, lecture 98", () => {
    expect(surfaceOpacity(36)).toEqual({ frame: 82, panel: 64, list: 75, reader: 98 });
  });
  it("reste opaque à 0 %, borne à 60 %, et ne rend jamais le lecteur plus de 2 % transparent", () => {
    expect(surfaceOpacity(0)).toEqual({ frame: 100, panel: 100, list: 100, reader: 100 });
    expect(surfaceOpacity(99)).toEqual(surfaceOpacity(60));
    expect(surfaceOpacity(60).reader).toBe(98);
    expect(surfaceOpacity(-5)).toEqual(surfaceOpacity(0));
  });
  it("le cadre ne prend que la moitié du taux (contraste du texte posé dessus)", () => {
    expect(surfaceOpacity(60).frame).toBe(70);
  });
});

describe("checkWallpaper", () => {
  it("refuse ce qui n'est ni JPEG, ni PNG, ni WebP, et ce qui dépasse 4 Mo", () => {
    expect(() => checkWallpaper(Buffer.from("GIF89a"))).toThrow();
    expect(() => checkWallpaper(Buffer.from("<svg/>"))).toThrow();
    const big = Buffer.alloc(MAX_WALLPAPER_BYTES + 1);
    Buffer.from([0xff, 0xd8, 0xff]).copy(big);
    expect(() => checkWallpaper(big)).toThrow();
  });
});

describe("composants partagés", () => {
  it("initiales : prénom et nom, ou les deux premières lettres d'un seul mot", () => {
    expect(initials("Camille Exemple")).toBe("CE");
    expect(initials("élodie de la Fontaine")).toBe("ÉF");
    expect(initials("Bureau")).toBe("BU");
    expect(initials("  ")).toBe("?");
    expect(initials("🙂 Léa")).toBe("LÉ");
  });
  it("poignée : largeur bornée, format large à partir de 1 440 px", () => {
    expect(clampWidth(200, 292, 520)).toBe(292);
    expect(clampWidth(600, 292, 520)).toBe(520);
    expect(clampWidth(401.6, 292, 520)).toBe(402);
    expect(formatOf(1440)).toBe("large");
    expect(formatOf(1280)).toBe("bureau");
  });
});
