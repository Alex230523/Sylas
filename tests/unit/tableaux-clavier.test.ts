import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Un tableau large défile dans son cadre (`.table-wrap`). Au clavier, on ne peut le faire défiler que si le cadre,
 * ou quelque chose dedans, prend le focus (WCAG 2.1.1 ; Safari ne le fait pas de lui-même). Un cadre sans lien ni
 * champ porte donc `tabIndex={0}`, un rôle et un nom.
 */
/** Ces composants n'affichent rien qui prenne le focus. */
const DISPLAY_ONLY = new Set(["StatusDot", "ContextChip", "Ago", "Progress", "Fragment"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (name.endsWith(".tsx")) out.push(path);
  }
  return out;
}

/** Le cadre entier, de sa balise ouvrante à sa fermeture. */
function block(source: string, start: number): string {
  let depth = 0;
  for (const m of source.slice(start).matchAll(/<div\b(?:[^>]|=>)*?(\/?)>|<\/div>/g)) {
    if (m[0] === "</div>") depth -= 1;
    else if (!m[1]) depth += 1;
    if (depth === 0) return source.slice(start, start + m.index + m[0].length);
  }
  return source.slice(start);
}

describe("tableaux qui défilent", () => {
  it("s'atteignent tous au clavier", () => {
    const unreachable: string[] = [];
    for (const path of walk("src")) {
      const source = readFileSync(path, "utf8");
      for (const m of source.matchAll(/<div\s[^>]*className="table-wrap[^"]*"(?:[^>]|=>)*>/g)) {
        if (/tabIndex=\{0\}/.test(m[0]) && /role="/.test(m[0]) && /aria-label/.test(m[0])) continue;
        const inside = [...block(source, m.index).matchAll(/<(Link|a|button|input|select|textarea|summary|[A-Z]\w+)\b/g)];
        if (inside.some((tag) => !DISPLAY_ONLY.has(tag[1]!))) continue;
        unreachable.push(`${path}:${source.slice(0, m.index).split("\n").length}`);
      }
    }
    expect(unreachable, 'ajouter tabIndex={0} role="group" aria-label="Tableau : …"').toEqual([]);
  });
});
