import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";
export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.thread.private"));
  } catch (error) {
    return failure(error);
  }
}
