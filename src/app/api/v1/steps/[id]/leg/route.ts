import { handle, idParam, noContent, readJson } from "@/lib/api/http";
import { requireAuthor } from "@/lib/api/principal";
import { legSchema } from "@/lib/api/schemas";
import { parseInput } from "@/lib/schemas";
import { setLeg } from "@/lib/services/steps";

/** How the travellers got to a step from the one before ([E22]). */
export async function PUT(request: Request, context: RouteContext<"/api/v1/steps/[id]/leg">) {
  return handle(async () => {
    await requireAuthor(request);
    const stepId = idParam((await context.params).id, "step_not_found");
    const { mode } = parseInput(legSchema, await readJson(request));
    await setLeg(stepId, mode ?? null);
    return noContent();
  });
}
