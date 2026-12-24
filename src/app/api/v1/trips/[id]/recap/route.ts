import { handle, idParam, json } from "@/lib/api/http";
import { requirePrincipal, requireReadableTrip } from "@/lib/api/principal";
import type { RecapDto } from "@/lib/api/schemas";
import { getRecap } from "@/lib/recap";

export const dynamic = "force-dynamic";

/** The trip in numbers ([E26]). */
export async function GET(request: Request, context: RouteContext<"/api/v1/trips/[id]/recap">) {
  return handle(async () => {
    const principal = await requirePrincipal(request);
    const trip = await requireReadableTrip(principal, idParam((await context.params).id, "trip_not_found"));
    const { recap } = await getRecap(trip);
    const { days, distance, farthest, longestLeg, favourite, ...counts } = recap;
    const rounded = <T extends { meters: number }>(value: T) => ({ ...value, meters: Math.round(value.meters) });
    return json({
      ...counts,
      ...(days !== null ? { days } : {}),
      distance: {
        ...rounded(distance),
        byMode: distance.byMode.map(({ by, meters }) => rounded({ by: by ?? "unknown", meters })),
      },
      ...(farthest ? { farthest: rounded(farthest) } : {}),
      ...(longestLeg ? { longestLeg: rounded(longestLeg) } : {}),
      ...(favourite ? { favourite } : {}),
    } satisfies RecapDto);
  });
}
