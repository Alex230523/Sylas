import { describe, expect, it } from "vitest";
import { fileKind, sameFileKey } from "@/domains/search/file-kinds";

describe("Recherche de fichiers (V7 12B)", () => {
  it("devine le genre par ce qui est annoncé, puis par l'extension", () => {
    expect(fileKind("application/pdf", "x")).toBe("pdf");
    expect(fileKind("application/octet-stream", "Scan.JPG")).toBe("image");
    expect(fileKind(null, "", "audio")).toBe("audio");
    expect(fileKind("application/vnd.ms-excel", "budget.xls")).toBe("document");
  });

  it("ne réunit deux fichiers que sur le nom ET la taille", () => {
    expect(sameFileKey("Contrat_Salle.pdf", 1200)).toBe(sameFileKey("contrat salle.pdf", 1200));
    expect(sameFileKey("facture.pdf", 1200)).not.toBe(sameFileKey("facture.pdf", 1300));
    expect([sameFileKey("facture.pdf", null), sameFileKey(null, 1200), sameFileKey("---.pdf", 5)]).toEqual([null, null, null]);
  });
});
