import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/recurring-deadlines — nouvelle échéance récurrente (première date et rythme saisis par Alex). Action `tasks.deadline.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json({ deadline: await ownerAction(request, "tasks.deadline.create") }, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
