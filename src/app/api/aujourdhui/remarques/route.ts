import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/aujourdhui/remarques — écarte une remarque de SYLAS pour la journée. Action `cockpit.remark.dismiss`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await ownerAction(request, "cockpit.remark.dismiss");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
