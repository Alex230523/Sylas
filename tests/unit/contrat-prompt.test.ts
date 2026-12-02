import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { API_KEY_PATTERN, CONTRACT_PATHS, CONTRACT_VERSION } from "../../packages/contrat-sylas/contrat";

/**
 * Le prompt donné à l'agent de code d'une application (Prêt, Volte…) recopie
 * le contrat, pour qu'il n'ait pas besoin du dépôt SYLAS : la copie ne doit
 * jamais dériver de contrat.ts, sinon une application implémenterait une
 * version que SYLAS ne lit plus.
 */
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const prompt = read("packages/contrat-sylas/PROMPT-APPLICATION.md");

describe("prompt d'implémentation du contrat SYLAS", () => {
  it("recopie contrat.ts à l'identique", () => {
    const copy = /<!-- contrat:début -->\s*```ts\n([\s\S]*?)```\s*<!-- contrat:fin -->/.exec(prompt)?.[1];
    expect(copy).toBe(read("packages/contrat-sylas/contrat.ts"));
  });

  it("annonce la version, les routes et la forme de clé du contrat", () => {
    expect(prompt).toContain(`contrat SYLAS v${CONTRACT_VERSION}`);
    for (const path of [CONTRACT_PATHS.info, CONTRACT_PATHS.tasks, CONTRACT_PATHS.requests, CONTRACT_PATHS.metrics, "/tasks/{id}/close"])
      expect(prompt).toContain(`\`${path}\``);
    expect(API_KEY_PATTERN.test(`sylas_app_${"a".repeat(43)}`)).toBe(true);
    expect(prompt).toContain("32 octets aléatoires en base64url, soit 43 caractères");
  });
});
