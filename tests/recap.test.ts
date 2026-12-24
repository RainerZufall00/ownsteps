import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUser } from "@/lib/auth";
import { refreshCountries } from "@/lib/countries";
import { formatDistance } from "@/lib/format";
import { getRecap } from "@/lib/recap";
import { saveReaction } from "@/lib/reactions";
import { refreshRoads } from "@/lib/route";
import { setShowRoute } from "@/lib/services/route";
import { createStepFromApp } from "@/lib/services/steps";
import { createTripFor } from "@/lib/services/trips";
import { getStep, getTrip } from "@/lib/trips";
import type { TravelMode } from "@/lib/route-geometry";

vi.mock("@/lib/geocode", async (original) => {
  const real = await original<typeof import("@/lib/geocode")>();
  return { ...real, reverseGeocode: vi.fn(real.reverseGeocode) };
});
const { reverseGeocode } = await import("@/lib/geocode");
const lookUp = vi.mocked(reverseGeocode);

type Place = [lat: number, lon: number, name: string];
const MUNICH: Place = [48.14, 11.58, "Munich"];
const INNSBRUCK: Place = [47.27, 11.4, "Innsbruck"];
const ROME: Place = [41.9, 12.5, "Rome"];

let userId: number;
let tripId: number;

beforeEach(async () => {
  lookUp.mockReset().mockResolvedValue({ placeName: null, countryCode: null });
  userId = (await createUser({ email: "a@example.com", name: "A", password: "long enough pw" })).id;
  tripId = (await createTripFor(userId, { title: "South" })).id;
});

afterEach(() => {
  process.env.GEOCODING = "off";
  delete process.env.ROUTING;
});

async function step([lat, lon, placeName]: Place, day: number, mode?: TravelMode, publish = true) {
  const { step: created } = await createStepFromApp(tripId, userId, {
    body: "x",
    placeName,
    lat,
    lon,
    occurredAt: `2026-07-0${day}T12:00:00Z`,
    publish,
    legs: mode ? [{ mode }] : undefined,
  });
  return created;
}

const recap = async () => (await getRecap((await getTrip(tripId))!)).recap;

describe("the recap of a trip", () => {
  it("is empty for a trip without steps", async () => {
    expect(await recap()).toEqual({
      days: null,
      countries: [],
      places: 0,
      photos: 0,
      videos: 0,
      distance: { meters: 0, estimated: false, byMode: [] },
      farthest: null,
      longestLeg: null,
      favourite: null,
    });
  });

  it("counts days, places and the stretches between published steps", async () => {
    await step(MUNICH, 1);
    const innsbruck = await step(INNSBRUCK, 3);
    const rome = await step(ROME, 5);
    await step(MUNICH, 6);
    await step([0, 0, "Secret"], 7, undefined, false);

    const result = await recap();
    expect(result).toMatchObject({ days: 6, places: 3 });
    expect(result.farthest?.stepId).toBe(rome.id);
    expect(result.farthest!.meters / 1000).toBeCloseTo(697, -1);
    // Rome to Munich is longer than Innsbruck to Rome.
    expect(result.longestLeg?.fromStepId).toBe(rome.id);
    expect(innsbruck.id).not.toBe(result.longestLeg?.stepId);
  });

  it("keeps means of travel to itself while the way isn't shown", async () => {
    process.env.ROUTING = "off";
    await step(MUNICH, 1);
    await step(INNSBRUCK, 2, "car");
    await step(ROME, 3, "flight");
    const hidden = (await recap()).distance;
    expect(hidden).toMatchObject({ estimated: true, byMode: [] });

    await setShowRoute(tripId, true);
    await refreshRoads(tripId);
    const shown = (await recap()).distance;
    expect(shown.byMode.map((entry) => entry.by)).toEqual(["flight", "car"]);
    // The road is unknown here, so that part stays a straight line.
    expect(shown.estimated).toBe(true);
    expect(shown.meters).toBeCloseTo(hidden.meters, -2);
  });

  it("names the step with the most reactions, unless they're off", async () => {
    const munich = await step(MUNICH, 1);
    const rome = await step(ROME, 2);
    await saveReaction(munich.id, "user:1", "heart");
    await saveReaction(rome.id, "user:1", "heart");
    await saveReaction(rome.id, "web:x", "wow");
    expect((await recap()).favourite).toEqual({ stepId: rome.id, reactions: 2 });

    const trip = (await getTrip(tripId))!;
    expect((await getRecap({ ...trip, showReactions: false })).recap.favourite).toBeNull();
  });

  it("looks up missing countries once, and not with GEOCODING=off", async () => {
    await step(ROME, 1);
    const second = await step(ROME, 2);
    await step([30, -40, "At sea"], 3);
    expect((await recap()).countries).toEqual([]);
    expect(lookUp).not.toHaveBeenCalled();

    process.env.GEOCODING = "on";
    lookUp.mockImplementation(async (lat) => ({ placeName: null, countryCode: lat > 40 ? "IT" : null }));
    expect((await recap()).countries).toEqual(["IT"]);
    await refreshCountries(tripId);
    await recap();
    // Both steps in Rome with one request, and the sea isn't asked about again.
    expect(lookUp).toHaveBeenCalledTimes(2);
    expect((await getStep(second.id))?.countryCode).toBe("IT");
  });
});

it("writes distances the way each language does", () => {
  expect(formatDistance(1_284_400, "en")).toBe("1,284 km");
  expect(formatDistance(1_284_400, "de")).toBe("1.284 km");
  expect(formatDistance(3_450, "de")).toBe("3,5 km");
});
