import { describe, expect, it } from "vitest";
import { DOCUMENT_PROMPT_VERSION, documentJsonSchema, documentResultSchema, documentUserContent } from "@/ai/prompts/document-reading";
import { folderKey, matchFolder, normalizeFolder } from "@/domains/documents/folders";
import { splitPersonName } from "@/domains/documents/people";

/** Documents, lecture poussée (29/12/2026) : sous-dossiers, lecture v2. Données fictives. */
describe("sous-dossier d'un document", () => {
  it("resserre les espaces, retire les barres et borne à 60 caractères", () => {
    expect(normalizeFolder("  Assurances   auto ")).toBe("Assurances auto");
    expect(normalizeFolder("Salaires/2027")).toBe("Salaires 2027");
    expect(normalizeFolder("..\\\\..\\\\etc")).toBe(".. .. etc");
    expect(normalizeFolder("x".repeat(80))).toHaveLength(60);
  });

  it("rien, ou des espaces : pas de sous-dossier", () => {
    expect(normalizeFolder("")).toBeNull();
    expect(normalizeFolder("   ")).toBeNull();
    expect(normalizeFolder(null)).toBeNull();
    expect(normalizeFolder("//")).toBeNull();
  });

  it("retrouve le dossier existant écrit autrement", () => {
    expect(folderKey("Écoles")).toBe(folderKey("ecoles"));
    expect(matchFolder("assurances", ["Salaires", "Assurances"])).toBe("Assurances");
    expect(matchFolder("Nouveau", ["Salaires"])).toBe("Nouveau");
    expect(matchFolder(null, ["Salaires"])).toBeNull();
  });
});

describe("lecture v2 d'un document", () => {
  const schema = documentResultSchema(["contrat", "autre"], ["perso", "club-fictif"]);
  const base = {
    title: "Contrat fictif",
    category: "contrat",
    summary: "Un contrat fictif.",
    facts: [],
    documentDate: "",
    expiresOn: "",
    tasks: [],
  };

  it("porte la version v2", () => {
    expect(DOCUMENT_PROMPT_VERSION).toBe("lecture-v2");
  });

  it("garde un projet de la liste, écarte un projet inventé", () => {
    expect(schema.parse({ ...base, project: "club-fictif", folder: "Assurances", people: [] })).toMatchObject({
      project: "club-fictif",
      folder: "Assurances",
    });
    expect(schema.parse({ ...base, project: "projet-invente", folder: "", people: [] })).toMatchObject({ project: null, folder: null });
  });

  it("lit encore une réponse à l'ancien format", () => {
    expect(schema.parse(base)).toMatchObject({ project: null, folder: null, people: [] });
  });

  it("garde une personne nommée, vide une coordonnée mal lue, écarte une ligne sans nom ni organisation", () => {
    const parsed = schema.parse({
      ...base,
      project: "",
      folder: "",
      people: [
        {
          name: "Camille Fictive",
          organization: "Exemple SA",
          email: "Camille@Example.test",
          phone: "+32 2 000 00 00",
          role: "Gestionnaire",
        },
        { name: "Lou Fictive", organization: "", email: "pas une adresse", phone: "appelez-moi", role: "" },
        { name: "", organization: "", email: "x@example.test", phone: "", role: "" },
      ],
    });
    expect(parsed.people).toEqual([
      {
        name: "Camille Fictive",
        organization: "Exemple SA",
        email: "camille@example.test",
        phone: "+32 2 000 00 00",
        role: "Gestionnaire",
      },
      { name: "Lou Fictive", organization: "", email: "", phone: "", role: "" },
    ]);
  });

  it("au plus cinq personnes", () => {
    const people = Array.from({ length: 9 }, (_, i) => ({ name: `Personne ${i}`, organization: "", email: "", phone: "", role: "" }));
    expect(schema.parse({ ...base, project: "", folder: "", people }).people).toHaveLength(5);
  });

  it("le schéma envoyé à Claude ferme la liste des projets", () => {
    const json = documentJsonSchema(["contrat"], ["perso"]) as { properties: { project: { enum: string[] } }; required: string[] };
    expect(json.properties.project.enum).toEqual(["", "perso"]);
    expect(json.required).toEqual(expect.arrayContaining(["project", "folder", "people"]));
  });

  it("donne à Claude les projets et les sous-dossiers existants, hors des balises du document", () => {
    const content = documentUserContent({
      today: "2026-12-29",
      fileName: "contrat.pdf",
      text: "Texte fictif.",
      projects: [{ id: "perso", label: "Perso" }],
      folders: ["Assurances"],
    });
    expect(content).toContain("Projets : perso (Perso)");
    expect(content).toContain("Sous-dossiers existants : Assurances");
    expect(content.indexOf("Sous-dossiers existants")).toBeLessThan(content.indexOf("<document>"));
  });
});

describe("personne citée par un document", () => {
  it("sépare le premier mot du reste", () => {
    expect(splitPersonName("Camille de la Fiction")).toEqual({ givenName: "Camille", familyName: "de la Fiction" });
    expect(splitPersonName("  Sam ")).toEqual({ givenName: "Sam", familyName: "" });
  });
});
