import { mkdtempSync, writeFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readMigrationFiles } from "@/lib/db/migrations";
import { qrMatrix, qrPath } from "@/lib/qr";

/** Règles des migrations SQL (db/README.md) et encodeur QR du TOTP. */
const MIGRATIONS = path.resolve("db/migrations");

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "sylas-migrations-"));
  for (const [name, sql] of Object.entries(files)) writeFileSync(path.join(dir, name), sql);
  return dir;
}

describe("migrations du dépôt", () => {
  // Un trou est permis : deux pull requests ouvertes en même temps prennent
  // deux numéros différents, et l'ordre de leurs fusions ne doit pas casser
  // main. Le doublon, lui, est refusé par readMigrationFiles.
  it("sont numérotées sans doublon, dans l'ordre, à partir de 0001", async () => {
    const files = await readMigrationFiles(MIGRATIONS);
    expect(files.length).toBeGreaterThanOrEqual(7);
    const numbers = files.map((file) => Number(file.name.slice(0, 4)));
    expect(numbers[0]).toBe(1);
    numbers.slice(1).forEach((n, index) => expect(n).toBeGreaterThan(numbers[index]!));
  });

  it("ne contiennent ni BEGIN ni COMMIT (le migrateur gère la transaction)", async () => {
    for (const name of await readdir(MIGRATIONS)) {
      const sql = await readFile(path.join(MIGRATIONS, name), "utf8");
      const code = sql.replace(/--.*$/gm, "");
      expect(code, name).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
    }
  });

  it("calculent une empreinte stable du contenu", async () => {
    const first = await readMigrationFiles(MIGRATIONS);
    const second = await readMigrationFiles(MIGRATIONS);
    expect(first.map((f) => f.checksum)).toEqual(second.map((f) => f.checksum));
    expect(first[0]!.checksum).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("lecture des fichiers de migration", () => {
  it("refuse un nom mal formé ou un numéro en double", async () => {
    await expect(readMigrationFiles(folder({ "1_init.sql": "" }))).rejects.toThrow(/Nom de migration invalide/);
    await expect(readMigrationFiles(folder({ "0001_Init.sql": "" }))).rejects.toThrow(/Nom de migration invalide/);
    await expect(readMigrationFiles(folder({ "0001_a.sql": "", "0001_b.sql": "" }))).rejects.toThrow(/en double/);
  });

  it("ignore les fichiers qui ne sont pas du SQL et trie par numéro", async () => {
    const files = await readMigrationFiles(folder({ "0002_b.sql": "SELECT 2;", "0001_a.sql": "SELECT 1;", "README.md": "#" }));
    expect(files.map((f) => f.name)).toEqual(["0001_a.sql", "0002_b.sql"]);
  });
});

describe("QR code du TOTP", () => {
  it("produit une matrice lisible : taille, motifs de repérage, zone de silence", () => {
    const uri = "otpauth://totp/SYLAS:alex%40example.test?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=SYLAS&digits=6&period=30";
    const m = qrMatrix(uri)!;
    expect(m.length % 4).toBe(1); // 21, 25, 29… : 17 + 4 × version
    const last = m.length - 7;
    for (const [x, y] of [
      [0, 0],
      [last, 0],
      [0, last],
    ] as const) {
      expect(m[y]![x] && m[y + 6]![x + 6] && m[y + 3]![x + 3]).toBe(true);
      expect(m[y + 1]![x + 1]).toBe(false);
    }
    expect(qrMatrix("A")!.length).toBe(21);
    expect(qrMatrix("z".repeat(3000))).toBeNull();
    const svg = qrPath(qrMatrix("A")!);
    expect(svg.size).toBe(29);
    expect(svg.d.startsWith("M4 4h1v1h-1z")).toBe(true);
  });
});
