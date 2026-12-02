import { createConversation } from "@/domains/assistant/chat";
import { assertSameOrigin, failure, json } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/assistant/conversations — nouvelle conversation avec SYLAS. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    return json({ conversation: await createConversation(getPool(), "web") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
