import { describe, expect, it } from "vitest";
import { AUTO_RELOAD_GAP_MS, errorKind, shouldAutoReload } from "../../src/components/shell/error-kind";

describe("erreurs que personne n'a attrapées", () => {
  it("reconnaît le code d'une version précédente, quel que soit le navigateur", () => {
    for (const text of [
      "ChunkLoadError Failed to load chunk /_next/static/chunks/3lb-2jpuoj84_.js from module 964893",
      "ChunkLoadError Loading chunk 412 failed.",
      "TypeError Failed to fetch dynamically imported module: https://sylas.example.test/_next/static/chunks/a.js",
      "TypeError Importing a module script failed.",
      "TypeError error loading dynamically imported module",
    ])
      expect(errorKind(text), text).toBe("stale");
  });

  it("laisse passer ce qui n'est pas une panne", () => {
    for (const text of [
      "AbortError The user aborted a request.",
      "Error NEXT_REDIRECT",
      "Error Minified React error #418; visit https://react.dev/errors/418",
      "ResizeObserver loop completed with undelivered notifications.",
      "ResizeObserver loop limit exceeded",
      "Script error.",
    ])
      expect(errorKind(text), text).toBe("ignore");
  });

  it("distingue une coupure de réseau d'une vraie erreur", () => {
    expect(errorKind("TypeError Failed to fetch")).toBe("network");
    expect(errorKind("TypeError Load failed")).toBe("network");
    expect(errorKind("TypeError NetworkError when attempting to fetch resource.")).toBe("network");
    expect(errorKind("TypeError Cannot read properties of undefined (reading 'id')")).toBe("error");
    expect(errorKind("")).toBe("error");
    // Un morceau de code manquant reste « code périmé », même si le navigateur parle de « fetch ».
    expect(errorKind("TypeError Failed to fetch dynamically imported module")).toBe("stale");
  });

  it("recharge tout seul, sauf pendant une saisie ou juste après l'avoir déjà fait", () => {
    const now = 1_000_000;
    expect(shouldAutoReload({ editing: false, lastReloadAt: null, now })).toBe(true);
    expect(shouldAutoReload({ editing: true, lastReloadAt: null, now })).toBe(false);
    expect(shouldAutoReload({ editing: false, lastReloadAt: now - 5_000, now })).toBe(false);
    expect(shouldAutoReload({ editing: false, lastReloadAt: now - AUTO_RELOAD_GAP_MS - 1, now })).toBe(true);
  });
});
