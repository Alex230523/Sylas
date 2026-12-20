import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/contacts/doublons { a, b, decision: "ignored" | "postponed" | "reset" } — ignore, reporte ou repropose une paire. Action `crm.duplicate.decide`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await ownerAction(request, "crm.duplicate.decide");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
