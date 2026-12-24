import { handle, idParam, noContent, readJson } from "@/lib/api/http";
import { principalReactor, requirePrincipal, requireReadableTrip } from "@/lib/api/principal";
import { reactionSchema } from "@/lib/api/schemas";
import { parseInput } from "@/lib/schemas";
import { react } from "@/lib/services/reactions";
import { requireStep } from "@/lib/services/steps";
import type { Reaction } from "@/lib/view-types";

type Context = RouteContext<"/api/v1/steps/[id]/reaction">;

/** The caller's reaction to a step ([E23]) – authors and readers alike. */
async function save(
  request: Request,
  context: Context,
  readReaction: () => Promise<Reaction | null>,
) {
  return handle(async () => {
    const principal = await requirePrincipal(request);
    const stepId = idParam((await context.params).id, "step_not_found");
    const reaction = await readReaction();
    const step = await requireStep(stepId);
    const trip = await requireReadableTrip(principal, step.tripId);
    const reactor = principalReactor(principal);
    await react({ trip, stepId, reactor, reaction, clientKey: reactor });
    return noContent();
  });
}

export async function PUT(request: Request, context: Context) {
  return save(
    request,
    context,
    async () => parseInput(reactionSchema, await readJson(request)).reaction,
  );
}

export async function DELETE(request: Request, context: Context) {
  return save(request, context, async () => null);
}
