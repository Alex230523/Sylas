import { publicUrl } from "@/lib/env";
import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";

/**
 * POST /api/proches/invitations { name, spaces } — invite un proche (action
 * `members.invite`, connexion récente). Le lien n'est rendu qu'ici, une fois :
 * seule son empreinte est gardée.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { invitation, token } = await ownerAction(request, "members.invite");
    return json({ invitation, url: new URL(`/invitation/${token}`, publicUrl()).href }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
