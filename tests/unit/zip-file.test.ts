import { describe, expect, it } from "vitest";
import { readZipDirectory, readZipEntry } from "@/components/sport/zip-file";
import { makeZip } from "../support/zip";

describe("lecture d'un .zip par tranches", () => {
  const long = "ligne fictive\n".repeat(5000);
  const zip = new Blob([
    new Uint8Array(makeZip({ "export/activities.csv": long, "export/activities/1.gpx": "<gpx/>", "été.txt": "accent" })),
  ]);

  it("liste les fichiers et rend leur contenu", async () => {
    const entries = await readZipDirectory(zip);
    expect(entries.map((e) => e.name)).toEqual(["export/activities.csv", "export/activities/1.gpx", "été.txt"]);
    expect(entries[0]!.size).toBe(long.length);
    expect(entries[0]!.compressedSize).toBeLessThan(long.length);
    expect(new TextDecoder().decode(await readZipEntry(zip, entries[0]!, 1_000_000))).toBe(long);
    expect(new TextDecoder().decode(await readZipEntry(zip, entries[2]!, 100))).toBe("accent");
  });

  it("refuse un fichier plus lourd que la limite, même si sa taille annoncée ment", async () => {
    const entries = await readZipDirectory(zip);
    await expect(readZipEntry(zip, entries[0]!, 1000)).rejects.toThrow("trop lourd");
    await expect(readZipEntry(zip, { ...entries[0]!, size: 10 }, 1000)).rejects.toThrow("trop lourd");
  });

  it("refuse ce qui n'est pas une archive", async () => {
    await expect(readZipDirectory(new Blob(["pas une archive"]))).rejects.toThrow("archive .zip");
  });
});
