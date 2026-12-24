import { uploadStatus } from "@/lib/partial-uploads";
import { handleWeb } from "@/lib/web-route";

/** Which parts of a large file the server already has ([E25]). */
export async function GET(_request: Request, context: RouteContext<"/api/uploads/[id]">) {
  return handleWeb(async ({ user }) => Response.json(await uploadStatus(user.id, (await context.params).id)));
}
