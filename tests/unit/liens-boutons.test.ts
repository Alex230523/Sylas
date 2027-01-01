import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Garde-fou des boutons-liens (demande d'Alex du 01/01/2027) : un lien qui est seul (raccourci d'en-tête, saut
 * dans la page, retour, « tout voir ») est un bouton, `LinkButton` de `src/components/hud.tsx`, jamais un mot
 * bleu (`className="lnk"`) ni un libellé qui finit par « → » ou commence par « ← ».
 *
 * Chaque plafond est le nombre mesuré le jour où la règle a été posée ; il ne peut que baisser. Si ce test
 * échoue, un lien texte seul vient d'être ajouté : le remplacer par `LinkButton`. Quand un lot en convertit,
 * baisser le plafond dans la même pull request, jusqu'à zéro.
 */
/** Mesurés le 1er janvier 2027, après la conversion de Contacts, Réglages, Documents, Finances, Aujourd'hui, Santé, Sport, Mails, Journal, Inventaire et Hub. */
const TEXT_LINKS_MAX = 33;
const ARROW_LABELS_MAX = 14;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (name.endsWith(".tsx")) out.push(path);
  }
  return out;
}

const sources = walk("src").map((path) => ({ path, source: readFileSync(path, "utf8") }));

/** Ce qu'il y a entre la balise ouvrante et la balise fermante d'un lien, tel qu'écrit. */
function bodies(source: string): string[] {
  return [...source.matchAll(/<(Link|a)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => m[2]!.trim());
}
/** Une flèche au bout du libellé (avant d'éventuels guillemets, accolades ou balises fermantes) ou à son début. */
const ARROW_END = /→(?:\s|["'`}]|<\/[a-z]+>)*$/;
const ARROW_START = /^(?:\s|["'`{]|<[a-z][^>]*>)*←/;

describe("boutons-liens", () => {
  it("n'ajoute pas de lien texte seul (classe `lnk`)", () => {
    const found = sources.flatMap(({ path, source }) =>
      [...source.matchAll(/className=(?:"[^"]*\blnk\b[^"]*"|\{[^}]*\blnk\b[^}]*\})/g)].map(() => path),
    );
    expect(found.length, "remplacer par LinkButton (src/components/hud.tsx)").toBeLessThanOrEqual(TEXT_LINKS_MAX);
  });

  it("n'ajoute pas de libellé de lien avec une flèche", () => {
    const found = sources.flatMap(({ path, source }) =>
      bodies(source)
        .filter((label) => ARROW_END.test(label) || ARROW_START.test(label))
        .map((label) => `${path} : ${label.slice(0, 60)}`),
    );
    expect(found.length, "une icône de LinkButton (back, next), pas une flèche dans le texte").toBeLessThanOrEqual(ARROW_LABELS_MAX);
  });

  it("le bouton-lien reste le petit bouton de toujours", () => {
    const hud = readFileSync("src/components/hud.tsx", "utf8");
    expect(hud).toContain('<Link className="btn small" id={id} href={href} scroll={scroll}');
  });
});
