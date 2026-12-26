import { describe, expect, it } from "vitest";
import { instantDrop, instantSet, instantValues, type InstantState } from "../../src/components/use-instant";

describe("réponse immédiate d'une case", () => {
  const first = ["liste du serveur"];
  const empty: InstantState<string> = { basis: first, values: {} };

  it("la valeur choisie vaut pour la liste en cours, et plusieurs cases se cumulent", () => {
    const one = instantSet(empty, first, "a", "done");
    const two = instantSet(one, first, "b", "done");
    expect(instantValues(two, first)).toEqual({ a: "done", b: "done" });
  });

  it("une nouvelle liste du serveur fait foi : plus aucune valeur immédiate", () => {
    const one = instantSet(empty, first, "a", "done");
    const reread = ["liste relue"];
    expect(instantValues(one, reread)).toEqual({});
    // Un choix fait sur la nouvelle liste ne ramène pas l'ancien.
    expect(instantValues(instantSet(one, reread, "b", "todo"), reread)).toEqual({ b: "todo" });
  });

  it("un échec retire la valeur, sans toucher aux autres", () => {
    const two = instantSet(instantSet(empty, first, "a", "done"), first, "b", "done");
    expect(instantValues(instantDrop(two, "a"), first)).toEqual({ b: "done" });
    expect(instantDrop(two, "absente")).toBe(two);
  });
});
