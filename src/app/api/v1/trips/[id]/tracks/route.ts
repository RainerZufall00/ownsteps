import { handle, idParam, json, problem } from "@/lib/api/http";
import { requireAuthor } from "@/lib/api/principal";
import { trackDto } from "@/lib/api/serialize";
import { MAX_TRACK_BYTES } from "@/lib/limits";
import { withMultipart } from "@/lib/multipart";
import { importTrack } from "@/lib/services/route";

/**
 * Imports a GPX file (multipart, field `file`). Excluded from the proxy
 * matcher like every large upload (src/proxy.ts).
 */
export async function POST(request: Request, context: RouteContext<"/api/v1/trips/[id]/tracks">) {
  return handle(async () => {
    const { user } = await requireAuthor(request);
    const tripId = idParam((await context.params).id, "trip_not_found");
    return withMultipart(request, () => MAX_TRACK_BYTES, async (form) => {
      const file = form.file("file");
      if (!file) return problem("no_file");
      const track = await importTrack(tripId, user.id, file, {
        trimEnds: form.fields.get("trimEnds") !== "false",
      });
      return json(trackDto(track), 201);
    });
  });
}
