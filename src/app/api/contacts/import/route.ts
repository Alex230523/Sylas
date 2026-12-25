import { MAX_IMPORT_BYTES } from "@/domains/crm/import";
import { ownerUploadAction } from "@/server/actions";
import { failure, json } from "@/server/http";
import { importSourceOf } from "@/server/import-upload";

/** POST /api/contacts/import (fichier, sheet, mapping, digest, choices, tag, icloud) — action `crm.contacts.import`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(
      await ownerUploadAction(request, "crm.contacts.import", MAX_IMPORT_BYTES + 64 * 1024, (upload) => ({
        ...importSourceOf(upload),
        digest: upload.fields.digest ?? "",
        choices: upload.fields.choices ?? "",
        tag: upload.fields.tag || null,
        inICloud: upload.fields.icloud === "oui",
      })),
    );
  } catch (error) {
    return failure(error);
  }
}
