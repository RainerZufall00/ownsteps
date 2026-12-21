import { describe, expect, it } from "vitest";
import { mainPart } from "@/lib/main-part";

const PLACES = {
  FRA: [50.0, 8.6], MUC: [48.1, 11.6], DXB: [25.2, 55.3],
  SYD: [-33.9, 151.2], MEL: [-37.8, 145.0], CNS: [-16.9, 145.8], PER: [-31.9, 115.9],
  BKK: [13.7, 100.5], HKT: [7.9, 98.3], SIN: [1.35, 103.8],
  PMI: [39.6, 2.7], ALC: [39.85, 3.1], SOL: [39.8, 2.7],
  VRN: [45.4, 11.0], ROM: [41.9, 12.5], NAP: [40.9, 14.3],
  SFO: [37.8, -122.4], NYC: [40.7, -74.0],
  // Either side of the date line.
  SUV: [-18.1, 178.4], TVU: [-16.7, -179.9], APW: [-13.8, -171.8],
} satisfies Record<string, [number, number]>;

/** The places the map opens on. */
function shown(route: string) {
  const steps = route.split(" ").map((name) => {
    const [lat, lon] = PLACES[name as keyof typeof PLACES];
    return { name, lat, lon };
  });
  return mainPart(steps).map((step) => step.name).join(" ");
}

describe("the part of the route the map opens on", () => {
  it.each([
    ["the airport at home", "FRA SYD MEL CNS PER", "SYD MEL CNS PER"],
    ["the way there and back", "FRA SYD MEL CNS PER FRA", "SYD MEL CNS PER"],
    ["a stopover", "FRA DXB SYD MEL CNS", "SYD MEL CNS"],
    ["a short flight", "FRA PMI SOL ALC FRA", "PMI SOL ALC"],
    ["a flight to several countries", "FRA BKK HKT SYD MEL CNS FRA", "BKK HKT SYD MEL CNS"],
    ["the first two steps there", "FRA SYD MEL", "SYD MEL"],
    ["a trip across the date line", "FRA SUV TVU APW", "SUV TVU APW"],
  ])("leaves out %s", (_, route, expected) => {
    expect(shown(route)).toBe(expected);
  });

  it.each([
    ["a road trip that starts at home", "MUC VRN ROM NAP"],
    ["a trip around the world", "FRA BKK SYD SFO NYC FRA"],
    ["a far-off stop in the middle", "SYD MEL SIN CNS PER"],
    ["as many steps at home as away", "FRA MUC SYD MEL"],
    ["a single place away", "FRA SYD"],
    ["steps in one place", "SYD SYD SYD"],
    ["a single step", "SYD"],
  ])("keeps %s", (_, route) => {
    expect(shown(route)).toBe(route);
  });

  it("copes with no steps", () => {
    expect(mainPart([])).toEqual([]);
  });
});
