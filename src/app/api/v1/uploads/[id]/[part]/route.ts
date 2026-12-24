import { handle, noContent } from "@/lib/api/http";
import { requireAuthor } from "@/lib/api/principal";
import { savePart } from "@/lib/partial-uploads";

/**
 * One part of a large file, as the raw body ([E25]); `POST /steps/{id}/media`
 * with its `uploadId` puts them together. Excluded from the proxy matcher
 * like every upload.
 */
export async function PUT(request: Request, context: RouteContext<"/api/v1/uploads/[id]/[part]">) {
  return handle(async () => {
    const { user } = await requireAuthor(request);
    const { id, part } = await context.params;
    await savePart(user.id, id, Number(part), request);
    return noContent();
  });
}
