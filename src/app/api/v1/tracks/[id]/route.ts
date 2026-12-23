import { handle, idParam, noContent } from "@/lib/api/http";
import { requireAuthor } from "@/lib/api/principal";
import { removeTrack } from "@/lib/services/route";

export async function DELETE(request: Request, context: RouteContext<"/api/v1/tracks/[id]">) {
  return handle(async () => {
    await requireAuthor(request);
    await removeTrack(idParam((await context.params).id, "track_not_found"));
    return noContent();
  });
}
