import { describe, expect, it } from "vitest";
import { MODELS, PURPOSES } from "@/ai/models";
import { fromOllamaResponse, toOllamaRequest } from "@/ai/ollama";
import { checkTarget, defaultRoute, effectiveCategories, parseTarget, plan, PURPOSE_DATA, type ProviderSettings } from "@/ai/policy";

/** Lot 18 (ADR 0048) : politique des données, routage, traduction vers Ollama — règles pures. */
const ALL = ["publique", "personnelle", "tiers", "finances"] as const;
const providers = (ollama: Partial<ProviderSettings> = {}): ProviderSettings[] => [
  { id: "anthropic", enabled: true, categories: [...ALL], baseUrl: null },
  { id: "ollama", enabled: true, categories: [...ALL], baseUrl: "http://127.0.0.1:11434", ...ollama },
];

describe("politique des données", () => {
  it("chaque usage déclare ses données, et la route par défaut est son modèle Claude", () => {
    for (const purpose of Object.keys(PURPOSES) as (keyof typeof PURPOSES)[]) {
      expect(PURPOSE_DATA[purpose].length).toBeGreaterThan(0);
      expect(defaultRoute(purpose).primary).toEqual({ provider: "anthropic", model: PURPOSES[purpose].model });
    }
  });

  it("un fournisseur qui entraîne sur les données ne reçoit que des données publiques, quoi qu'on règle", () => {
    const settings: ProviderSettings = { id: "anthropic", enabled: true, categories: [...ALL], baseUrl: null };
    expect(effectiveCategories(settings, { label: "Offre gratuite", local: false, trainsOnData: true })).toEqual(["publique"]);
    expect(effectiveCategories(settings)).toEqual([...ALL]);
  });

  it("écarte un fournisseur éteint, sans adresse, ou qui ne reçoit pas ces données", () => {
    const local = { provider: "ollama" as const, model: "qwen3:8b" };
    expect(checkTarget("tri", local, providers())).toBeNull();
    expect(checkTarget("tri", local, providers({ enabled: false }))?.reason).toMatch(/pas activé/);
    expect(checkTarget("tri", local, providers({ baseUrl: null }))?.reason).toMatch(/adresse/);
    expect(checkTarget("tri", local, providers({ categories: ["publique"] }))?.reason).toMatch(/de tiers/);
    expect(checkTarget("genres", local, providers({ categories: ["publique"] }))).toBeNull();
  });

  it("garde l'ordre préféré puis secours, sans les cibles refusées", () => {
    const route = {
      primary: { provider: "ollama" as const, model: "qwen3:8b" },
      fallback: { provider: "anthropic" as const, model: MODELS.haiku },
    };
    expect(plan("tri", route, providers()).targets.map((t) => t.provider)).toEqual(["ollama", "anthropic"]);
    const refused = plan("tri", route, providers({ categories: [] }));
    expect(refused.targets.map((t) => t.provider)).toEqual(["anthropic"]);
    expect(refused.refused).toHaveLength(1);
  });

  it("lit une cible « fournisseur:modèle », modèles Claude connus seulement", () => {
    expect(parseTarget("ollama:qwen3:8b")).toEqual({ provider: "ollama", model: "qwen3:8b" });
    expect(parseTarget(`anthropic:${MODELS.sonnet}`)).toEqual({ provider: "anthropic", model: MODELS.sonnet });
    expect(parseTarget("anthropic:gpt-5")).toBeNull();
    expect(parseTarget("gemini:flash")).toBeNull();
    expect(parseTarget("ollama:modèle avec espace")).toBeNull();
  });
});

describe("traduction vers Ollama", () => {
  it("ne garde de Claude que le texte, les outils et le schéma ; la réflexion ne passe pas", () => {
    const request = toOllamaRequest({
      model: "qwen3:8b",
      max_tokens: 300,
      system: [{ type: "text", text: "Consignes", cache_control: { type: "ephemeral" } }],
      messages: [
        { role: "user", content: [{ type: "text", text: "Bonjour" }] },
        {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "…", signature: "x" },
            { type: "text", text: "Salut" },
          ],
        },
      ],
      output_config: { effort: "low", format: { type: "json_schema", schema: { type: "object" } } },
    });
    expect(request).toEqual({
      model: "qwen3:8b",
      stream: false,
      format: { type: "object" },
      options: { num_predict: 300 },
      messages: [
        { role: "system", content: "Consignes" },
        { role: "user", content: "Bonjour" },
        { role: "assistant", content: "Salut" },
      ],
    });
  });

  it("une réponse coupée par la limite se lit comme « max_tokens »", () => {
    const response = fromOllamaResponse(
      { model: "qwen3:8b", message: { content: '{"type":' }, done_reason: "length", eval_count: 300 },
      "o1",
    );
    expect(response).toMatchObject({ stop_reason: "max_tokens", usage: { input_tokens: 0, output_tokens: 300 } });
    expect(() => fromOllamaResponse({ pas: "ollama" }, "o2")).toThrow(/illisible/);
  });
});
