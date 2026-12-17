import { AppError } from "@/lib/errors";
import { storeInVault } from "@/domains/documents/documents";
import { CATEGORY_IDS, MAX_FILE_BYTES, titleFromFileName, type Category } from "@/domains/documents/format";
import { readDocumentWithClaude } from "@/domains/documents/reading";
import { assertSameOrigin, failure, json, readUpload, requestMeta } from "@/server/http";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/deposer/document — dépose un fichier dans le coffre chiffré,
 * puis, si Alex le veut (champ `lire`), le fait lire par Claude : résumé,
 * faits, tâches proposées. Connexion récente, comme le coffre.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request, { recentAuth: true });
    const upload = await readUpload(request, MAX_FILE_BYTES + 1024 * 1024);
    if (!upload.file) throw new AppError("INVALID_INPUT", "aucun fichier reçu");
    const asked = upload.fields.categorie ?? "";
    const category: Category = (CATEGORY_IDS as readonly string[]).includes(asked) ? (asked as Category) : "autre";
    const chosen = (upload.fields.titre ?? "").trim().slice(0, 200);
    const title = chosen || titleFromFileName(upload.file.name).slice(0, 200) || "Document déposé";
    const pool = getPool();
    const keyring = getKeyring();
    const id = await storeInVault(pool, keyring, { title, category }, upload.file, "owner", requestMeta(request));
    if (upload.fields.lire !== "1") return json({ id, reading: null }, { status: 201 });
    const reading = await readDocumentWithClaude(pool, { keyring }, id, "owner", undefined, { adoptTitle: !chosen });
    return json(
      {
        id,
        reading:
          reading.status === "done"
            ? { status: "done", title: reading.reading.title, summary: reading.reading.summary, proposals: reading.proposals }
            : reading,
      },
      { status: 201 },
    );
  } catch (error) {
    return failure(error);
  }
}
