import "server-only";

import { throttled, USER_AGENT } from "./geocode";
import { rounded } from "./gpx";
import { simplify, simplifyTo, type Line, type Point, type TravelMode } from "./route-geometry";

/**
 * The road between two places, from the OSRM servers FOSSGIS runs for
 * OpenStreetMap ([E22]) – free and without a key, like Photon and Nominatim.
 * Their policy: at most one request per second, an identifying User-Agent,
 * no heavy use, and a credit on the map. So a road is asked for once, when
 * an author picks the means of travel, and then stored.
 */
const SERVER = "https://routing.openstreetmap.de";
const PROFILES: Partial<Record<TravelMode, string>> = { car: "car", bike: "bike", foot: "foot" };

/** Finer than the map shows; a road has far more bends than anyone sees. */
const TOLERANCE_M = 20;
const MAX_POINTS = 1_500;
/** A place this far from any road isn't on the way (an island, the sea). */
const MAX_SNAP_M = 10_000;

/** Whether the server may ask for roads. `GEOCODING=off` already means: no coordinates to anyone. */
export function routingEnabled() {
  const off = (name: string) => process.env[name]?.trim().toLowerCase() === "off";
  return !off("ROUTING") && !off("GEOCODING");
}

export function followsRoads(mode: TravelMode) {
  return mode in PROFILES;
}

type OsrmAnswer = {
  code?: string;
  routes?: { geometry?: { coordinates?: Point[] } }[];
  waypoints?: { distance?: number }[];
};

/**
 * The way by road; null if there is none, undefined if the service didn't
 * answer – then it's worth asking again later.
 */
export async function fetchRoad(mode: TravelMode, from: Point, to: Point): Promise<Line | null | undefined> {
  const url = new URL(
    `${SERVER}/routed-${PROFILES[mode]}/route/v1/driving/` +
      [from, to].map(([lon, lat]) => `${lon.toFixed(5)},${lat.toFixed(5)}`).join(";"),
  );
  url.searchParams.set("overview", "full");
  url.searchParams.set("geometries", "geojson");
  try {
    const answer = await throttled("osrm", async () => {
      const response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
      // "No route" comes with status 400 and an answer to read.
      return (await response.json()) as OsrmAnswer;
    });
    if (answer.code === "NoRoute" || answer.code === "NoSegment") return null;
    const road = answer.routes?.[0]?.geometry?.coordinates;
    if (answer.code !== "Ok" || !road) return undefined;
    if (answer.waypoints?.some((point) => (point.distance ?? 0) > MAX_SNAP_M)) return null;
    // The road starts at the nearest street; the line should start at the marker.
    const [line] = simplifyTo([simplify([from, ...road, to], TOLERANCE_M)], MAX_POINTS, TOLERANCE_M * 2);
    return line.map(rounded);
  } catch (error) {
    console.warn("[route] the routing service didn't answer:", error instanceof Error ? error.message : error);
    return undefined;
  }
}
