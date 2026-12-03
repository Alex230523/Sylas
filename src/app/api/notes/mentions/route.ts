import { z } from "zod";
import { kindLabel } from "@/lib/items/kinds";
import { mentionCandidates } from "@/domains/notes/notes";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/notes/mentions?q=… — éléments proposés pour un [[lien]] dans l'éditeur. */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const q = z
      .string()
      .max(100)
      .catch("")
      .parse(new URL(request.url).searchParams.get("q") ?? "");
    const items = await mentionCandidates(getPool(), q, 8);
    return json({ items: items.map((i) => ({ id: i.id, label: i.title, kind: kindLabel(i.kind) })) });
  } catch (error) {
    return failure(error);
  }
}
