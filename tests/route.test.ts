import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { stepLegs, tripTracks } from "@/db/schema";
import { createUser } from "@/lib/auth";
import { tripAlbum } from "@/lib/export/album";
import { en } from "@/lib/i18n/en";
import type { TravelLeg, TravelMode } from "@/lib/route-geometry";
import { addTrack, getRoute, listLegs, refreshRoads } from "@/lib/route";
import { setShowRoute } from "@/lib/services/route";
import { createStepFromApp, patchStep, removeStep, saveLegs, saveStep } from "@/lib/services/steps";
import { createTripFor } from "@/lib/services/trips";
import { getTrip } from "@/lib/trips";
import { resetDatabase } from "./helpers/db";
import { readZip } from "./helpers/zip";

vi.mock("@/lib/geocode", async (original) => ({
  ...(await original<typeof import("@/lib/geocode")>()),
  // Without the second between two requests.
  throttled: (_: string, request: () => unknown) => request(),
}));

type Place = [lat: number, lon: number];
const MUNICH: Place = [48.14, 11.58];
const NUREMBERG: Place = [49.45, 11.08];
const BERLIN: Place = [52.52, 13.4];

const fetchMock = vi.fn();
/** The road the service answers with: a detour between the two places asked for. */
function answerRoad(url: URL) {
  const [from, to] = url.pathname.split("/").at(-1)!.split(";").map((pair) => pair.split(",").map(Number));
  const middle = [(from[0] + to[0]) / 2 + 0.5, (from[1] + to[1]) / 2];
  return Response.json({
    code: "Ok",
    routes: [{ geometry: { coordinates: [from, middle, to] } }],
    waypoints: [{ distance: 5 }, { distance: 5 }],
  });
}

let userId: number;
let tripId: number;

beforeEach(async () => {
  process.env.GEOCODING = "on";
  resetDatabase();
  fetchMock.mockReset().mockImplementation(async (url: URL) => answerRoad(url));
  vi.stubGlobal("fetch", fetchMock);
  userId = (await createUser({ email: "a@example.com", name: "A", password: "long enough pw" })).id;
  tripId = (await createTripFor(userId, { title: "Germany" })).id;
});

afterEach(async () => {
  await refreshRoads(tripId);
  process.env.GEOCODING = "off";
  delete process.env.ROUTING;
  vi.unstubAllGlobals();
});

async function step([lat, lon]: Place, day: number, way: TravelMode | TravelLeg[] = []) {
  const { step: created } = await createStepFromApp(tripId, userId, {
    body: "x",
    placeName: "Somewhere",
    lat,
    lon,
    occurredAt: `2026-07-0${day}T12:00:00Z`,
    publish: true,
    legs: typeof way === "string" ? [{ mode: way }] : way,
  });
  return created;
}

const route = async () => getRoute((await getTrip(tripId))!);

describe("the way through a trip", () => {
  it("shows nothing and asks nobody until it's switched on", async () => {
    await step(MUNICH, 1);
    await step(NUREMBERG, 2, "car");
    await refreshRoads(tripId);
    expect(await route()).toEqual({ lines: [], roads: false });
    expect(fetchMock).not.toHaveBeenCalled();

    // Switching it on looks up what was chosen before.
    await setShowRoute(tripId, true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await route()).roads).toBe(true);
    expect((await route()).lines).toEqual([
      { style: "solid", points: [[11.58, 48.14], [11.83, 48.795], [11.08, 49.45]] },
    ]);
  });

  it("asks for each road once, politely", async () => {
    await setShowRoute(tripId, true);
    await step(MUNICH, 1);
    const nuremberg = await step(NUREMBERG, 2);
    await saveLegs(nuremberg.id, [{ mode: "bike" }]);
    await saveLegs(nuremberg.id, [{ mode: "bike" }]);
    await patchStep(nuremberg.id, { body: "Edited" });
    await refreshRoads(tripId);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(
      "https://routing.openstreetmap.de/routed-bike/route/v1/driving/11.58000,48.14000;11.08000,49.45000?overview=full&geometries=geojson",
    );
    expect(init.headers["User-Agent"]).toMatch(/^OwnSteps/);
  });

  it("never shows a road that no longer fits", async () => {
    await setShowRoute(tripId, true);
    await step(MUNICH, 1);
    const last = await step(BERLIN, 3, "car");
    await refreshRoads(tripId);
    expect((await route()).roads).toBe(true);

    // A step in between while the service is down: straight lines, not the old road.
    fetchMock.mockRejectedValue(new Error("down"));
    const between = await step(NUREMBERG, 2);
    await refreshRoads(tripId);
    expect(await route()).toEqual({
      lines: [{ style: "solid", points: [[11.58, 48.14], [11.08, 49.45], [13.4, 52.52]] }],
      roads: false,
    });

    // Back up: any later change finds the road.
    fetchMock.mockImplementation(async (url: URL) => answerRoad(url));
    await patchStep(last.id, { body: "Edited" });
    await refreshRoads(tripId);
    expect((await route()).roads).toBe(true);

    await removeStep(between.id);
    await refreshRoads(tripId);
    expect((await route()).lines[0].points).toHaveLength(3);
  });

  it("remembers that there is no road, and draws a straight line", async () => {
    await setShowRoute(tripId, true);
    await step(MUNICH, 1);
    fetchMock.mockImplementation(async () => Response.json({ code: "NoRoute" }, { status: 400 }));
    const far = await step(BERLIN, 2, "car");
    await refreshRoads(tripId);
    await patchStep(far.id, { body: "Edited" });
    await refreshRoads(tripId);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await route()).lines).toEqual([{ style: "solid", points: [[11.58, 48.14], [13.4, 52.52]] }]);
  });

  it("asks nobody for flights, or with ROUTING=off", async () => {
    await setShowRoute(tripId, true);
    await step(MUNICH, 1);
    await step(BERLIN, 2, "flight");
    process.env.ROUTING = "off";
    await step(NUREMBERG, 3, "car");
    await refreshRoads(tripId);
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await route()).lines.map((line) => line.style)).toEqual(["dashed", "solid"]);
  });

  it("keeps the means of travel when a form doesn't mention it, and clears it on request", async () => {
    const there = await step(BERLIN, 1, "train");
    await saveStep(there.id, { body: "From the web", placeName: "Berlin", lat: "52.52", lon: "13.4" });
    expect(await listLegs(tripId)).toEqual([{ stepId: there.id, legs: [{ mode: "train" }] }]);
    await saveStep(there.id, { body: "x", legs: [] });
    expect(await listLegs(tripId)).toEqual([]);
    await expect(saveStep(there.id, { body: "x", legs: [{ mode: "rocket" }] })).rejects.toMatchObject({
      code: "invalid_request",
    });
  });

  it("draws every stretch when they changed on the way", async () => {
    await setShowRoute(tripId, true);
    await step(MUNICH, 1);
    const airport = { name: "Airport", lat: 48.35, lon: 11.79 };
    const landing = { name: "BER", lat: 52.36, lon: 13.5 };
    const there = await step(BERLIN, 2, [
      { mode: "car", to: airport },
      { mode: "flight", to: landing },
      { mode: "train" },
    ]);
    await refreshRoads(tripId);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const { lines, roads } = await route();
    expect(roads).toBe(true);
    expect(lines.map((line) => [line.style, line.points[0], line.points.at(-1)])).toEqual([
      ["solid", [11.58, 48.14], [11.79, 48.35]],
      ["dashed", [11.79, 48.35], [13.4, 52.52]],
    ]);
    expect(lines[1].points).toContainEqual([13.5, 52.36]);

    // Another plan for the last stretch: only the new road is asked for.
    const plan: TravelLeg[] = [{ mode: "car", to: airport }, { mode: "flight", to: landing }, { mode: "car" }];
    await saveLegs(there.id, plan);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await route()).lines.map((line) => line.style)).toEqual(["solid", "dashed", "solid"]);
    const row = () => db.select().from(stepLegs).where(eq(stepLegs.stepId, there.id)).get();
    expect(Object.keys((await row())!.roads)).toHaveLength(2);

    // A moved step needs its own road again; the one to the airport stays.
    await patchStep(there.id, { lat: 52.5, lon: 13.3 });
    await refreshRoads(tripId);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(Object.keys((await row())!.roads)).toHaveLength(2);
  });

  it("shows the way to the first step from where they changed", async () => {
    await setShowRoute(tripId, true);
    await step(BERLIN, 1, [{ mode: "car", to: { name: "Airport", lat: 48.35, lon: 11.79 } }, { mode: "flight" }]);
    await refreshRoads(tripId);
    // Nobody knows where the drive to the airport began.
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await route()).lines.map((line) => [line.style, line.points[0]])).toEqual([["dashed", [11.79, 48.35]]]);
  });

  it("wants a place for every change, and forgets legs that say nothing", async () => {
    const there = await step(BERLIN, 1, "car");
    await expect(saveStep(there.id, { body: "x", legs: [{ mode: "car" }, { mode: "ship" }] })).rejects.toMatchObject({
      code: "travel_stop_missing",
    });
    expect(await listLegs(tripId)).toEqual([{ stepId: there.id, legs: [{ mode: "car" }] }]);
    await saveStep(there.id, { body: "x", legs: [{}] });
    expect(await listLegs(tripId)).toEqual([]);
  });

  it("orders tracks by when they were recorded and goes with the trip", async () => {
    await setShowRoute(tripId, true);
    const line = (lon: number) => [[[lon, 50], [lon + 0.1, 50.1]]] as [number, number][][];
    await addTrack({ tripId, name: "b.gpx", startedAt: 2, endedAt: 3, lines: line(20) });
    await addTrack({ tripId, name: "none.gpx", startedAt: null, endedAt: null, lines: line(30) });
    await addTrack({ tripId, name: "a.gpx", startedAt: 1, endedAt: 2, lines: line(10) });
    expect((await route()).lines.map((l) => l.points[0][0])).toEqual([10, 20, 30]);

    const there = await step(BERLIN, 1, "ship");
    const { deleteTrip } = await import("@/lib/trips");
    await deleteTrip(tripId);
    expect(await db.select().from(tripTracks)).toEqual([]);
    expect(await db.select().from(stepLegs).where(eq(stepLegs.stepId, there.id))).toEqual([]);
  });
});

it("credits the routing service in the album only if the map shows its roads", async () => {
  await step(MUNICH, 1);
  await step(NUREMBERG, 2, "car");
  const html = async () => {
    const album = await tripAlbum((await getTrip(tripId))!, "en", en);
    const files = readZip(Buffer.from(await new Response(album.stream).arrayBuffer()));
    expect(files.has("germany/map.jpg")).toBe(true);
    return files.get("germany/index.html")!.toString("utf8");
  };
  expect(await html()).not.toContain("FOSSGIS");
  await setShowRoute(tripId, true);
  const shown = await html();
  for (const part of ["FOSSGIS", "openstreetmap.org/copyright", "© OpenStreetMap contributors", "opendatacommons.org/licenses/odbl", "openstreetmap.org/fixthemap"]) {
    expect(shown).toContain(part);
  }
});
