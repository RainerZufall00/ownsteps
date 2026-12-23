import { describe, expect, it } from "vitest";
import { buildRoute, greatCircle, meters, simplify, simplifyTo, type Line, type Point, type RouteStep } from "@/lib/route-geometry";

const MUNICH: Point = [11.58, 48.14];
const NUREMBERG: Point = [11.08, 49.45];
const BERLIN: Point = [13.4, 52.52];
const SYDNEY: Point = [151.21, -33.87];

const at = (place: Point, mode: RouteStep["mode"] = null, road: Line | null = null): RouteStep => ({ place, mode, road });

/** A recorded line from place to place with points in between. */
function recorded(...places: Point[]): Line {
  return places.flatMap((place, i) => {
    if (i === 0) return [place];
    const from = places[i - 1];
    return [1, 2, 3, 4].map((n): Point => [
      from[0] + ((place[0] - from[0]) * n) / 4,
      from[1] + ((place[1] - from[1]) * n) / 4 + (n === 2 ? 0.05 : 0),
    ]);
  });
}

describe("thinning", () => {
  it("drops points on a straight line and keeps the bends and ends", () => {
    const line: Line = [[10, 50], [10.1, 50], [10.2, 50], [10.2, 50.1], [10.2, 50.2]];
    expect(simplify(line, 100)).toEqual([[10, 50], [10.2, 50], [10.2, 50.2]]);
  });

  it("gets below the limit, however much was recorded", () => {
    const noisy: Line = Array.from({ length: 60_000 }, (_, i) => [10 + i / 10_000, 50 + Math.sin(i) / 100]);
    const [line] = simplifyTo([noisy], 5_000, 10);
    expect(line.length).toBeLessThanOrEqual(5_000);
    expect(line[0]).toEqual(noisy[0]);
    expect(line.at(-1)).toEqual(noisy.at(-1));
  });

  it("measures across the 180th meridian the short way", () => {
    expect(simplify([[179.9, 0], [-180, 0], [-179.9, 0]], 100)).toHaveLength(2);
  });
});

describe("great circle", () => {
  it("bends towards the pole and keeps its ends", () => {
    const [line, ...more] = greatCircle([-74, 40.7], [2.35, 48.86]);
    expect(more).toEqual([]);
    expect(line[0]).toEqual([-74, 40.7]);
    expect(line.at(-1)).toEqual([2.35, 48.86]);
    expect(Math.max(...line.map(([, lat]) => lat))).toBeGreaterThan(50);
  });

  it("is cut at the 180th meridian instead of crossing the whole map", () => {
    for (const [from, to] of [[SYDNEY, [-118.4, 33.9]], [[-118.4, 33.9], SYDNEY]] as [Point, Point][]) {
      const lines = greatCircle(from, to);
      expect(lines).toHaveLength(2);
      expect(Math.abs(lines[0].at(-1)![0])).toBe(180);
      expect(lines[1][0]).toEqual([-lines[0].at(-1)![0], lines[0].at(-1)![1]]);
      for (const line of lines) {
        for (let i = 1; i < line.length; i++) expect(Math.abs(line[i][0] - line[i - 1][0])).toBeLessThan(180);
      }
    }
  });

  it("copes with the same place twice", () => {
    expect(greatCircle(MUNICH, MUNICH)).toEqual([[MUNICH, MUNICH]]);
  });
});

describe("the way through a trip", () => {
  it("is a straight line where nothing is known, drawn in one go", () => {
    expect(buildRoute([at(MUNICH), at(NUREMBERG), at(BERLIN)], [])).toEqual([
      { style: "solid", points: [MUNICH, NUREMBERG, BERLIN] },
    ]);
    expect(buildRoute([at(MUNICH)], [])).toEqual([]);
  });

  it("follows the road, and dashes what has none", () => {
    const road: Line = [MUNICH, [11.4, 48.8], NUREMBERG];
    expect(buildRoute([at(MUNICH), at(NUREMBERG, "car", road), at(BERLIN, "train")], [])).toEqual([
      { style: "solid", points: road },
      { style: "dashed", points: [NUREMBERG, BERLIN] },
    ]);
    // The road isn't known (yet): straight, but not dashed.
    expect(buildRoute([at(MUNICH), at(NUREMBERG, "car")], [])).toEqual([
      { style: "solid", points: [MUNICH, NUREMBERG] },
    ]);
  });

  it("prefers the recorded track over road and straight line", () => {
    const track = recorded(MUNICH, NUREMBERG, BERLIN);
    const lines = buildRoute([at(MUNICH), at(NUREMBERG, "car", [MUNICH, NUREMBERG]), at(BERLIN)], [track]);
    expect(lines).toHaveLength(1);
    expect(lines[0].points).toContainEqual(track[2]);
  });

  it("fills only the stretch no track covers", () => {
    const track = recorded(MUNICH, NUREMBERG);
    expect(buildRoute([at(MUNICH), at(NUREMBERG), at(BERLIN)], [track]).at(-1)!.points.slice(-2)).toEqual([NUREMBERG, BERLIN]);
  });

  it("doesn't take the way back for the way there", () => {
    // Only the drive back from Nuremberg to Munich was recorded.
    const lines = buildRoute([at(MUNICH), at(NUREMBERG, "train")], [recorded(NUREMBERG, MUNICH)]);
    expect(lines.filter((line) => line.style === "dashed")).toHaveLength(1);
  });

  it("accepts a track from the outskirts if the places are far apart, not between neighbours", () => {
    // Steps sit in the middle of town, recordings start at a hotel 8 km out.
    const hotel: Point = [11.69, 48.14];
    expect(buildRoute([at(MUNICH), at(NUREMBERG)], [recorded(hotel, NUREMBERG)])).toHaveLength(1);
    // Two posts in the same town don't make Munich a place of neighbours.
    expect(buildRoute([at(MUNICH), at([11.581, 48.14]), at(NUREMBERG)], [recorded(hotel, NUREMBERG)])).toHaveLength(1);
    const dachau: Point = [11.43, 48.26];
    expect(buildRoute([at(MUNICH), at(dachau)], [recorded(hotel, dachau)])).toHaveLength(2);
  });

  it("joins one file per day", () => {
    const lines = buildRoute([at(MUNICH), at(BERLIN)], [recorded(MUNICH, NUREMBERG), recorded(NUREMBERG, BERLIN)]);
    expect(lines).toHaveLength(1);
    expect(lines[0].style).toBe("solid");
  });

  it("draws only the stretches of a leg no track covers", () => {
    const airport: Point = [11.79, 48.35];
    const steps: RouteStep[] = [at(MUNICH), { ...at(airport, "car"), change: true }, at(BERLIN, "flight")];
    const lines = buildRoute(steps, [recorded(MUNICH, airport)]);
    expect(lines.map((line) => line.style)).toEqual(["solid", "dashed"]);
    expect(lines[1].points[0]).toEqual(airport);
  });

  it("trusts a track from step to step more than the places entered in between", () => {
    const track = recorded(MUNICH, NUREMBERG, BERLIN);
    // Entered well off the way that was really taken.
    const off: RouteStep = { ...at([10.3, 50.2], "car"), change: true };
    expect(buildRoute([at(MUNICH), off, at(BERLIN, "train")], [track])).toHaveLength(1);
  });

  it("draws a flight between two recordings from airport to airport", () => {
    const airport: Point = [11.79, 48.35];
    const landing: Point = [151.18, -33.94];
    const lines = buildRoute(
      [at(MUNICH), at(SYDNEY, "flight")],
      [recorded(MUNICH, airport), recorded(landing, SYDNEY)],
    );
    const flight = lines.filter((line) => line.style === "dashed");
    expect(flight).toHaveLength(1);
    expect(flight[0].points[0]).toEqual(airport);
    expect(flight[0].points.at(-1)).toEqual(landing);
  });
});

it("measures distances", () => {
  expect(meters(MUNICH, BERLIN) / 1000).toBeCloseTo(504, -1);
});
