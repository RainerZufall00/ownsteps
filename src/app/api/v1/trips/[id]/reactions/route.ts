import { handle, idParam, json } from "@/lib/api/http";
import { principalReactor, requirePrincipal, requireReadableTrip } from "@/lib/api/principal";
import type { TripReactionsDto } from "@/lib/api/schemas";
import { getReactions } from "@/lib/reactions";
import { REACTIONS } from "@/lib/view-types";

export const dynamic = "force-dynamic";

/** How people reacted to the trip's steps ([E23]); who it was only for authors. */
export async function GET(request: Request, context: RouteContext<"/api/v1/trips/[id]/reactions">) {
  return handle(async () => {
    const principal = await requirePrincipal(request);
    const tripId = idParam((await context.params).id, "trip_not_found");
    const trip = await requireReadableTrip(principal, tripId);
    if (!trip.showReactions) return json({ enabled: false, steps: [] } satisfies TripReactionsDto);

    const reactions = await getReactions(tripId, principalReactor(principal), {
      withPeople: principal.kind === "author",
    });
    return json({
      enabled: true,
      steps: [...reactions].map(([stepId, { counts, mine, people }]) => ({
        stepId,
        counts: REACTIONS.flatMap((reaction) => {
          const count = counts[reaction];
          return count ? [{ reaction, count }] : [];
        }),
        ...(mine ? { mine } : {}),
        ...(people
          ? { people: people.map(({ reaction, name }) => ({ reaction, ...(name ? { name } : {}) })) }
          : {}),
      })),
    } satisfies TripReactionsDto);
  });
}
