import { handle, json } from "@/lib/api/http";
import { requireAuthor } from "@/lib/api/principal";
import { uploadStatus } from "@/lib/partial-uploads";

/** Which parts of a large file the server already has ([E25]). */
export async function GET(request: Request, context: RouteContext<"/api/v1/uploads/[id]">) {
  return handle(async () => {
    const { user } = await requireAuthor(request);
    return json(await uploadStatus(user.id, (await context.params).id));
  });
}
