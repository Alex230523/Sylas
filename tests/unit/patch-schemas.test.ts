import { describe, expect, it } from "vitest";
import { z } from "zod";

/**
 * Garde-fou : un schéma de modification ne doit remplir AUCUN champ absent.
 *
 * Avec Zod 4, `schema.partial()` garde les `.default(x)` : un PATCH qui ne
 * touchait que le titre d'une trouvaille la remettait « à trier », et un PATCH
 * sur les notes d'un élément du homestead vidait ses espaces. `patchOf`
 * (src/lib/patch.ts) retire les valeurs par défaut. Ce test parcourt tous les
 * schémas de modification exportés par les domaines.
 */
const modules = import.meta.glob<Record<string, unknown>>("../../src/domains/**/*.ts", { eager: true });

type Def = { type: string; innerType?: unknown; in?: unknown; shape?: Record<string, unknown> };
const defOf = (schema: unknown): Def | undefined => (schema as { _zod?: { def?: Def } })?._zod?.def;

/** L'objet sous les enveloppes (refine, pipe, optional…). */
function objectOf(schema: unknown): Record<string, unknown> | null {
  let current = schema;
  for (let i = 0; i < 10; i++) {
    const def = defOf(current);
    if (!def) return null;
    if (def.type === "object") return def.shape ?? null;
    current = def.type === "pipe" ? def.in : def.innerType;
  }
  return null;
}

/** Vrai si le champ porte une valeur par défaut, sous ses enveloppes. */
function hasDefault(field: unknown): boolean {
  let current = field;
  for (let i = 0; i < 10; i++) {
    const def = defOf(current);
    if (!def) return false;
    if (def.type === "default" || def.type === "prefault") return true;
    if (!["optional", "nullable", "pipe"].includes(def.type)) return false;
    current = def.type === "pipe" ? def.in : def.innerType;
  }
  return false;
}

describe("schémas de modification des domaines", () => {
  const patches = Object.entries(modules).flatMap(([file, exports]) =>
    Object.entries(exports)
      .filter(([name, value]) => /Patch/.test(name) && value instanceof z.ZodType)
      .map(([name, value]) => ({ where: `${file.replace("../../src/domains/", "")} › ${name}`, shape: objectOf(value) })),
  );

  it("en trouve assez pour que le test serve", () => {
    expect(patches.length).toBeGreaterThan(20);
  });

  it("aucun ne remplit un champ absent (utiliser patchOf plutôt que partial)", () => {
    const filled = patches.flatMap(({ where, shape }) =>
      Object.entries(shape ?? {})
        .filter(([, field]) => hasDefault(field))
        .map(([key]) => `${where} : ${key}`),
    );
    expect(filled).toEqual([]);
  });
});
