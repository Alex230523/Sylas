import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Chaque page privée et chaque route API porte elle-même son contrôle d'accès (AGENTS.md, règles 3 et 4) : la mise en
 * page n'est pas une barrière, et un oubli ne se verrait pas à l'écran. Une route qui n'est pas réservée à Alex est
 * nommée ici, avec ce qui la garde ; en ajouter une demande donc de le dire.
 */
const APP = join(process.cwd(), "src/app");
const files = (dir: string, name: string) =>
  readdirSync(join(APP, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(name))
    .map((f) => join(dir, f));
const source = (file: string) => readFileSync(join(APP, file), "utf8");

/** Routes ouvertes à autre chose que la session d'Alex : préfixe → le contrôle attendu dans le fichier. */
const OTHER_GUARDS: [string, RegExp][] = [
  ["api/agents/v1/", /requireAgent\(/],
  ["api/capture/", /authenticateCaptureToken\(/],
  ["api/assistant/siri/", /authenticateCaptureToken\(/],
  ["api/espaces/", /requireMemberApi\(|memberAction\(/],
  ["api/invitation/", /claimInvitation\(/],
  // La wishlist partagée par un lien (ADR 0081) : le jeton de l'adresse est le seul droit, vérifié par le domaine.
  ["api/w/", /publicWishlist\(/],
  ["api/installation/", /setupToken/],
  // Better Auth gère lui-même ses sessions ; l'état du serveur ne dit rien de privé.
  ["api/auth/", /./],
  ["api/health/", /./],
];

describe("Contrôle d'accès de chaque page et de chaque route", () => {
  it("une page privée appelle requireOwnerPage", () => {
    const pages = files("(owner)", "page.tsx").filter((f) => !f.includes("[...catchAll]"));
    expect(pages.length).toBeGreaterThan(50);
    expect(pages.filter((f) => !source(f).includes("requireOwnerPage("))).toEqual([]);
  });

  it("une route API vérifie la session d'Alex, ou le contrôle déclaré ici", () => {
    const routes = files("api", "route.ts");
    expect(routes.length).toBeGreaterThan(100);
    const open = routes.filter((f) => {
      const code = source(f);
      const other = OTHER_GUARDS.find(([prefix]) => f.startsWith(prefix));
      if (other?.[1].test(code)) return false;
      return !/requireOwnerApi\(|ownerAction\(|ownerUploadAction\(/.test(code);
    });
    expect(open).toEqual([]);
  });
});

describe("Frontière serveur / navigateur", () => {
  /**
   * Une fonction exportée d'un fichier « use client » ne s'appelle pas depuis une page rendue par le serveur : la page
   * tombe, et seulement quand la ligne est atteinte. Vu le 23/12/2026 : la fiche d'une personne plantait dès qu'un
   * rappel y était actif. Une fonction utile aux deux côtés vit dans `src/domains` ou `src/lib`.
   */
  it("aucun fichier du serveur n'importe une fonction (hors composant ou hook) d'un fichier « use client »", () => {
    const root = join(process.cwd(), "src");
    const all = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
    const code = new Map(all.map((f) => [f, readFileSync(join(root, f), "utf8")]));
    // La directive est la première ligne utile : on saute les commentaires qui la précèdent, sans expression régulière coûteuse.
    const isClient = (text: string) => {
      let rest = text.trimStart();
      while (rest.startsWith("/*") || rest.startsWith("//")) {
        const [mark, size] = rest.startsWith("/*") ? (["*/", 2] as const) : (["\n", 1] as const);
        const end = rest.indexOf(mark);
        if (end < 0) return false;
        rest = rest.slice(end + size).trimStart();
      }
      return rest.startsWith('"use client"') || rest.startsWith("'use client'");
    };
    const exported = new Map(
      [...code]
        .filter(([, text]) => isClient(text))
        .map(([f, text]) => [f, new Set([...text.matchAll(/export (?:async )?(?:function|const) ([a-z]\w*)/g)].map((m) => m[1]!))]),
    );
    expect(exported.size).toBeGreaterThan(50);
    const crossings: string[] = [];
    for (const [file, text] of code) {
      if (isClient(text)) continue;
      for (const [, names, from] of text.matchAll(/import \{([^}]*)\} from "([^"]+)"/g)) {
        const base = from!.startsWith("@/") ? from!.slice(2) : from!.startsWith(".") ? normalize(join(dirname(file), from!)) : null;
        const target = base && [`${base}.tsx`, `${base}.ts`].find((f) => exported.has(f));
        if (!target) continue;
        for (const name of names!.split(",").map((n) => n.trim()))
          // Un fichier partagé sans directive peut servir un hook à un composant du navigateur : ce n'est pas un appel serveur.
          if (exported.get(target)!.has(name) && !/^use[A-Z]/.test(name)) crossings.push(`${file} → ${name} (${target})`);
      }
    }
    expect(crossings).toEqual([]);
  });
});
