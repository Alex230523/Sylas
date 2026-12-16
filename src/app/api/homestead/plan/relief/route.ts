import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PUT /api/homestead/plan/relief { relief } — le relief du terrain. Action `homestead.relief.save`. */
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    await ownerAction(request, "homestead.relief.save", (body) => body, { maxBytes: 600 * 1024 });
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
