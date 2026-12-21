import { listRule, previewRule } from "@/domains/crm/directory";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/contacts/listes/apercu — { match, conditions } : combien de personnes et lesquelles, sans rien enregistrer. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    return json(await previewRule(getPool(), await readJson(request, listRule)));
  } catch (error) {
    return failure(error);
  }
}
