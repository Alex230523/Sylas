import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** POST /api/citations — garde une citation. Action `notes.quote.create`. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "notes.quote.create"), { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
