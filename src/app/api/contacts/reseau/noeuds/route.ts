import { searchNodes } from "@/domains/crm/paths";
import { failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/contacts/reseau/noeuds?q=…[&organisations=non] — fiches, mentions et organisations dont le nom contient q. */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const params = new URL(request.url).searchParams;
    const q = (params.get("q") ?? "").slice(0, 100);
    return json({ nodes: await searchNodes(getPool(), q, params.get("organisations") !== "non") });
  } catch (error) {
    return failure(error);
  }
}
