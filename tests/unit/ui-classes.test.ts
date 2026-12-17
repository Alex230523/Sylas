import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Classes du design system qui ne se confondent pas. `.check` est le bouton
 * rond qui coche une tâche (44 px, une case de 20 px, encre blanche) : posé
 * sur le libellé d'une case à cocher, il serrait le texte dans 20 px, en
 * blanc (période de flow, 17/12/2026). Une case avec son libellé : `.toggle`.
 */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith(".tsx") ? [path] : [];
  });
}

describe("classes d'interface", () => {
  it("aucun libellé de case à cocher ne porte la classe du bouton de tâche", () => {
    const offenders = files("src").filter((f) => /<label[^>]*className="check"/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
