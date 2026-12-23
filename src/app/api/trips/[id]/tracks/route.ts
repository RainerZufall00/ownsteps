import { ServiceError } from "@/lib/errors";
import { MAX_TRACK_BYTES } from "@/lib/limits";
import { withMultipart } from "@/lib/multipart";
import { importTrack } from "@/lib/services/route";
import { handleWeb } from "@/lib/web-route";

/**
 * Imports a GPX file from the trip's settings. Its own route like every
 * upload, excluded from the proxy – a Server Action's body would be capped.
 */
export async function POST(request: Request, context: RouteContext<"/api/trips/[id]/tracks">) {
  return handleWeb(async ({ user }) => {
    const { id } = await context.params;
    return withMultipart(request, () => MAX_TRACK_BYTES, async (form) => {
      const file = form.file("file");
      if (!file) throw new ServiceError("no_file");
      await importTrack(Number(id), user.id, file, {
        trimEnds: form.fields.get("trimEnds") !== "false",
      });
      return Response.json({ ok: true });
    });
  });
}
