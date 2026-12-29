import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

/**
 * Icônes de l'application : chaque icône annoncée existe, et Safari (qui ne lit pas une icône SVG) a de quoi dessiner
 * l'app du Dock. Sans image matricielle, il dessinait la première lettre du titre de la page (29/12/2026).
 */
describe("icônes de l'application", () => {
  const layout = readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8");
  const declared = [...layout.matchAll(/url: "(\/[^"]+\.(?:png|ico|svg))"/g)].map((m) => m[1]!);

  it("chaque icône de la mise en page et du manifeste existe dans public/", () => {
    const urls = [...declared, ...(manifest().icons ?? []).map((icon) => icon.src)];
    expect(urls.length).toBeGreaterThan(5);
    for (const url of urls) expect(existsSync(join(process.cwd(), "public", url)), url).toBe(true);
  });

  it("une icône matricielle pour Safari : un .ico, des PNG, et une grande icône Apple pour le Dock", () => {
    expect(declared).toContain("/favicon.ico");
    expect(declared).toContain("/icon-512.png");
    expect(declared).toContain("/apple-touch-icon.png");
    expect(declared).toContain("/apple-touch-icon-512.png");
    // Un vrai fichier ICO (en-tête 00 00 01 00), pas un PNG renommé.
    expect([...readFileSync(join(process.cwd(), "public/favicon.ico")).subarray(0, 4)]).toEqual([0, 0, 1, 0]);
  });

  it("aucune icône ne passe par le filtre des pages : Safari les demande sans session", () => {
    const proxy = readFileSync(join(process.cwd(), "src/proxy.ts"), "utf8");
    for (const prefix of ["favicon.ico", "icon", "apple-touch-icon", "manifest.webmanifest"]) expect(proxy).toContain(prefix);
  });
});
