import { z } from "zod";
import { captureTask } from "@/domains/tasks/capture";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * POST /api/tasks/quick { text, destination } — saisie rapide en français
 * (« Appeler le comptable demain 14h #pret »). Depuis la page Tâches, la tâche
 * est directement « à faire » ; depuis le cockpit, elle va « à trier ».
 */
export const dynamic = "force-dynamic";

const bodySchema = z.object({ text: z.string().trim().min(1).max(1000), destination: z.enum(["inbox", "todo"]).default("inbox") });

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const body = await readJson(request, bodySchema);
    const task = await captureTask(getPool(), { text: body.text }, { via: "quick-add", actor: "owner", status: body.destination });
    return json({ task }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
