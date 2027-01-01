import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Garde-fou des boutons-liens (demande d'Alex du 01/01/2027) : un lien qui est seul (raccourci d'en-tête, saut
 * dans la page, retour, « tout voir ») est un bouton, `LinkButton` de `src/components/hud.tsx`, jamais un mot
 * bleu (`className="lnk"`) ni un libellé avec une flèche « → » ou « ← ».
 *
 * La conversion est finie : il n'y a plus de plafond, mais la liste exacte des liens texte voulus. Si ce test
 * échoue, un lien texte vient d'être ajouté : le remplacer par `LinkButton`. N'allonger la liste que pour le nom
 * d'une ligne ou un mot dans une phrase, avec sa raison.
 */
const TEXT_LINKS: Record<string, { count: number; why: string }> = {
  "src/app/(owner)/documents/page.tsx": { count: 2, why: "arbre des dossiers : des noms dans une liste" },
  "src/app/(owner)/reglages/budget/page.tsx": { count: 1, why: "nom d'un modèle et son prix, qui se déplie" },
  "src/app/(owner)/sante/appareils/page.tsx": { count: 1, why: "sources d'un appareil, dans une phrase" },
  "src/app/(owner)/sport/page.tsx": { count: 1, why: "« Voir sur Strava » au bout de chaque ligne" },
  "src/components/crm/proposals.tsx": { count: 1, why: "« Inverser », dans une phrase" },
  "src/components/health/dossier-forms.tsx": { count: 1, why: "numéro de téléphone" },
  "src/components/homestead/plan/panes.tsx": { count: 3, why: "noms des parties du plan" },
  "src/components/inventory/bookcase.tsx": { count: 1, why: "titre d'un livre dans une liste" },
  "src/components/messages/relay.tsx": { count: 2, why: "mots dans une phrase" },
};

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

/** Une flèche au début ou au bout d'une ligne de texte (libellé d'un bouton, écrit sur sa propre ligne). */
const ARROW_LINE = /^\s*← \S|\S →\s*$/;
const COMMENT_LINE = /^\s*(?:\/\/|\*|\/\*|\{\/\*)/;

describe("boutons-liens", () => {
  it("n'ajoute pas de lien texte seul (classe `lnk`)", () => {
    const found: Record<string, number> = {};
    for (const { path, source } of sources) {
      const count = [...source.matchAll(/className=(?:"[^"]*\blnk\b[^"]*"|\{[^}]*\blnk\b[^}]*\})/g)].length;
      if (count) found[path] = count;
    }
    const expected = Object.fromEntries(Object.entries(TEXT_LINKS).map(([path, { count }]) => [path, count]));
    expect(found, "remplacer par LinkButton (src/components/hud.tsx)").toEqual(expected);
  });

  it("n'ajoute pas de flèche dans le libellé d'un lien ou d'un bouton", () => {
    const links = sources.flatMap(({ path, source }) =>
      bodies(source)
        .filter((label) => ARROW_END.test(label) || ARROW_START.test(label))
        .map((label) => `${path} : ${label.slice(0, 60)}`),
    );
    const lines = sources.flatMap(({ path, source }) =>
      source
        .split("\n")
        .filter((line) => ARROW_LINE.test(line) && !COMMENT_LINE.test(line))
        .map((line) => `${path} : ${line.trim().slice(0, 60)}`),
    );
    expect([...links, ...lines], "icône back ou next (LinkButton, ButtonIcon), pas une flèche dans le texte").toEqual([]);
  });

  it("le bouton-lien reste le petit bouton de toujours", () => {
    const hud = readFileSync("src/components/hud.tsx", "utf8");
    expect(hud).toContain('<Link className="btn small" id={id} href={href} scroll={scroll}');
  });
});
