import { handle, idParam, json } from "@/lib/api/http";
import { requirePrincipal, requireReadableTrip } from "@/lib/api/principal";
import type { RouteDto } from "@/lib/api/schemas";
import { trackDto } from "@/lib/api/serialize";
import { getRoute, listLegs, listTracks } from "@/lib/route";

export const dynamic = "force-dynamic";

/** The way between the steps ([E22]); what it's made of only for authors. */
export async function GET(request: Request, context: RouteContext<"/api/v1/trips/[id]/route">) {
  return handle(async () => {
    const principal = await requirePrincipal(request);
    const tripId = idParam((await context.params).id, "trip_not_found");
    const trip = await requireReadableTrip(principal, tripId);
    const { lines, roads } = await getRoute(trip);
    const route: RouteDto = { enabled: trip.showRoute, lines, creditRouting: roads };
    if (principal.kind === "author") {
      route.tracks = (await listTracks(tripId)).map(trackDto);
      route.legs = await listLegs(tripId);
    }
    return json(route);
  });
}
