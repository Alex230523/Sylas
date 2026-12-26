import { AppError } from "@/lib/errors";
import { LOGO_MAX_BYTES } from "@/domains/mail/logos";
import { ownerUploadAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/** POST /api/mails/logos (formulaire : `file`) — garder un logo pour les signatures (`mail.logo.add`) ; le type vient des octets. 4 Ko de marge : l'enveloppe du formulaire. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const logo = await ownerUploadAction(request, "mail.logo.add", LOGO_MAX_BYTES + 4096, ({ file }) => {
      if (!file) throw new AppError("INVALID_INPUT", "Aucun fichier reçu.");
      return { bytes: file.bytes };
    });
    return json({ logo });
  } catch (error) {
    return failure(error);
  }
}
