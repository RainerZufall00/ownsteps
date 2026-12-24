import { handle, idParam, noContent, readJson } from "@/lib/api/http";
import { requireAuthor } from "@/lib/api/principal";
import { photoOrderSchema } from "@/lib/api/schemas";
import { parseInput } from "@/lib/schemas";
import { sortPhotos } from "@/lib/services/media";

/** The order of a step's photos; the first one is its preview ([E24]). */
export async function PUT(request: Request, context: RouteContext<"/api/v1/steps/[id]/photo-order">) {
  return handle(async () => {
    await requireAuthor(request);
    const stepId = idParam((await context.params).id, "step_not_found");
    const { photoIds } = parseInput(photoOrderSchema, await readJson(request));
    await sortPhotos(stepId, photoIds);
    return noContent();
  });
}
