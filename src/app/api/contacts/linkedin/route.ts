import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { ownerUploadAction } from "@/server/actions";

/**
 * POST /api/contacts/linkedin (fichier « Connections.csv ») — relie les
 * contacts existants à leur profil LinkedIn (`crm.linkedin.import`). Rien
 * d'autre du fichier n'est gardé ; aucune fiche n'est créée.
 */
export const dynamic = "force-dynamic";

const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    return json(
      await ownerUploadAction(request, "crm.linkedin.import", MAX_BYTES, ({ file }) => {
        if (!file) throw new AppError("INVALID_INPUT", "joins le fichier Connections.csv de ton export LinkedIn");
        return { csv: file.bytes.toString("utf8") };
      }),
    );
  } catch (error) {
    return failure(error);
  }
}
