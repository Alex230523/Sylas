import { ownerAction } from "@/server/actions";
import { failure, json } from "@/server/http";
export async function POST(request: Request) {
  try {
    return json(await ownerAction(request, "messages.share"));
  } catch (error) {
    return failure(error);
  }
}
export async function DELETE(request: Request) {
  try {
    return json(await ownerAction(request, "messages.remove"));
  } catch (error) {
    return failure(error);
  }
}
