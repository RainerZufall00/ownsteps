/**
 * Geometry behind the way shown on the map ([E22]): thinning GPS tracks,
 * matching them with steps, great circles. Pure functions, no database.
 *
 * Points are `[lon, lat]`, the order GeoJSON and MapLibre use.
 */

export type Point = [lon: number, lat: number];
export type Line = Point[];

/** How someone got to a step from the one before. */
export const TRAVEL_MODES = ["car", "bike", "foot", "train", "ship", "flight"] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

/** Where the travellers changed from one means of travel to the next. */
export type TravelStop = { name: string; lat: number; lon: number };
/** A stretch with one means of travel; `to` is missing on the last one, which ends at the step. */
export type TravelLeg = { mode?: TravelMode; to?: TravelStop };

export type RouteLine = { style: "solid" | "dashed"; points: Line };

const RAD = Math.PI / 180;
const EARTH_M = 6_371_000;
/** A track passing a step this closely was there … */
const NEAR_M = 2_000;
/**
 * … or closer than this share of the way to the next place: a step sits in
 * the middle of its town, a recording starts at the hotel on the outskirts.
 */
const NEAR_SHARE = 0.1;
const NEAR_MAX_M = 25_000;
/** Points on the map for one trip, all tracks together. */
const MAX_POINTS = 5_000;

/** Great-circle distance in meters. */
export function meters(a: Point, b: Point) {
  const h =
    Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2 +
    Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The shorter way round: 179° to -179° are 2°, not 358°. */
function lonDelta(from: number, to: number) {
  return ((to - from + 540) % 360) - 180;
}

/** Distance in meters from `p` to the piece from `a` to `b`, on a plane around `p`. */
function metersToPiece(p: Point, a: Point, b: Point) {
  const scale = EARTH_M * RAD;
  const cos = Math.cos(p[1] * RAD);
  const ax = lonDelta(p[0], a[0]) * cos * scale;
  const ay = (a[1] - p[1]) * scale;
  const dx = lonDelta(a[0], b[0]) * cos * scale;
  const dy = (b[1] - a[1]) * scale;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Longest stretch looked at in one go: thinning a pathological line is quadratic. */
const WINDOW = 5_000;

/** Douglas–Peucker: drops points that lie within `tolerance` meters of the line without them. */
export function simplify(line: Line, tolerance: number): Line {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  const stack: [number, number][] = [];
  for (let start = 0; start < line.length - 1; start += WINDOW) {
    const end = Math.min(start + WINDOW, line.length - 1);
    keep[start] = keep[end] = 1;
    stack.push([start, end]);
  }
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let farthest = -1;
    let distance = tolerance;
    for (let i = start + 1; i < end; i++) {
      const d = metersToPiece(line[i], line[start], line[end]);
      if (d > distance) {
        distance = d;
        farthest = i;
      }
    }
    if (farthest === -1) continue;
    keep[farthest] = 1;
    stack.push([start, farthest], [farthest, end]);
  }
  return line.filter((_, index) => keep[index]);
}

/** Thins several lines until all together have at most `max` points. */
export function simplifyTo(lines: Line[], max: number, tolerance: number): Line[] {
  let result = lines;
  const count = () => result.reduce((sum, line) => sum + line.length, 0);
  // Every line keeps its two ends, so it can't always get below `max`.
  for (let meters = tolerance; count() > max && meters < 100_000; meters *= 2) {
    result = result.map((line) => simplify(line, meters));
  }
  return result;
}

/** The great circle – how planes fly – cut where it crosses the 180th meridian. */
export function greatCircle(from: Point, to: Point): Line[] {
  const vector = ([lon, lat]: Point) => [
    Math.cos(lat * RAD) * Math.cos(lon * RAD),
    Math.cos(lat * RAD) * Math.sin(lon * RAD),
    Math.sin(lat * RAD),
  ];
  const a = vector(from);
  const b = vector(to);
  const angle = meters(from, to) / EARTH_M;
  // The same place, or its antipode: no single way there.
  if (Math.sin(angle) < 1e-6) return [[from, to]];

  const count = Math.max(2, Math.ceil(angle / RAD / 2));
  const lines: Line[] = [[from]];
  let previous = from;
  for (let i = 1; i <= count; i++) {
    let point = to;
    if (i < count) {
      const wa = Math.sin((1 - i / count) * angle) / Math.sin(angle);
      const wb = Math.sin((i / count) * angle) / Math.sin(angle);
      const [x, y, z] = a.map((value, axis) => value * wa + b[axis] * wb);
      point = [Math.atan2(y, x) / RAD, Math.atan2(z, Math.hypot(x, y)) / RAD];
    }
    if (Math.abs(point[0] - previous[0]) > 180) {
      const edge = previous[0] > 0 ? 180 : -180;
      const toEdge = edge - previous[0];
      const share = toEdge / lonDelta(previous[0], point[0]);
      const lat = previous[1] + (point[1] - previous[1]) * share;
      lines.at(-1)!.push([edge, lat]);
      lines.push([[-edge, lat]]);
    }
    lines.at(-1)!.push(point);
    previous = point;
  }
  return lines;
}

/** Where along `line` it passes `place`: first and last piece within reach, or null. */
function passes(line: Line, place: Point, reach: number): { first: number; last: number } | null {
  let first = -1;
  let last = -1;
  for (let i = 0; i < line.length - 1; i++) {
    if (metersToPiece(place, line[i], line[i + 1]) > reach) continue;
    if (first === -1) first = i;
    last = i;
  }
  return first === -1 ? null : { first, last };
}

/** How closely a track must pass `place` to have been there. */
function reachOf(place: Point, steps: RouteStep[]) {
  // Several steps in the same town are one place.
  const others = steps.map((step) => meters(place, step.place)).filter((distance) => distance > NEAR_M);
  return Math.min(Math.max(NEAR_M, NEAR_SHARE * Math.min(...others)), NEAR_MAX_M);
}

/** Joins what ends where the next one begins, e.g. one file per day. */
function chain(lines: Line[]): Line[] {
  const chains: Line[] = [];
  for (const line of lines) {
    const before = chains.at(-1);
    if (before && meters(before.at(-1)!, line[0]) <= NEAR_M) before.push(...line);
    else chains.push([...line]);
  }
  return chains;
}

export type RouteStep = {
  place: Point;
  /** The way to this step from the one before. */
  mode: TravelMode | null;
  /** The road there, if it's known for exactly these two places. */
  road: Line | null;
  /** Not a step, only a place to change on the way to the next one. */
  change?: boolean;
};

/** Length of a line in meters. */
export function lengthOf(line: Line) {
  return line.slice(1).reduce((sum, point, i) => sum + meters(line[i], point), 0);
}

/** One stretch of the way, before stretches that follow each other are joined. */
export type RoutePiece = RouteLine & {
  /** A recorded track, or the means of travel if it was said. */
  by: TravelMode | "track" | null;
  /** The way really taken, as far as anyone knows – not just a straight line. */
  exact: boolean;
};

/** The way through the trip for the map. `steps` and `tracks` are in the order they happened. */
export function buildRoute(steps: RouteStep[], tracks: Line[]): RouteLine[] {
  const lines: RouteLine[] = [];
  for (const { style, points } of routePieces(steps, simplifyTo(tracks, MAX_POINTS, 10))) {
    // Continues the line before where it can: separate ones show at the joint.
    const before = lines.at(-1);
    const end = before?.points.at(-1);
    if (before?.style === style && end![0] === points[0][0] && end![1] === points[0][1]) {
      before.points.push(...points.slice(1));
    } else lines.push({ style, points: [...points] });
  }
  return lines;
}

/**
 * Between two steps the first of these that's known counts: the recorded
 * track, the chosen means of travel, a straight line.
 */
export function routePieces(steps: RouteStep[], tracks: Line[]): RoutePiece[] {
  const chains = chain(tracks);
  const pieces: RoutePiece[] = chains.map((points) => ({ style: "solid", points, by: "track", exact: true }));
  // An airport close to the first step doesn't make the two steps neighbours.
  const real = steps.filter((step) => !step.change);
  const reaches = chains.length > 0 ? steps.map((step) => reachOf(step.place, step.change ? steps : real)) : [];
  const passing = chains.map((line) => steps.map((step, i) => passes(line, step.place, reaches[i])));

  const recorded = (a: number, b: number) =>
    passing.some((at) => at[a] && at[b] && at[a]!.first <= at[b]!.last);

  let step = -1;
  for (let i = 1; i < steps.length; i++) {
    if (!steps[i - 1].change) step = i - 1;
    if (recorded(i - 1, i)) continue;
    // Recorded from step to step, it doesn't matter how closely the track
    // passes the places entered in between.
    const next = steps.findIndex((other, j) => j >= i && !other.change);
    if (step !== -1 && recorded(step, next)) continue;

    const { mode, road } = steps[i];
    if (road) {
      pieces.push({ style: "solid", points: road, by: mode, exact: true });
      continue;
    }
    // A logger switched off for the flight: the gap runs from where the track
    // ends to where the next one starts, not from step to step. Not if the
    // track also passes steps beyond the gap – then it didn't end there.
    const left = passing.findLastIndex((at) => at[i - 1] && !at.some((pass, j) => pass && j >= i));
    const reached = passing.findIndex((at) => at[i] && !at.some((pass, j) => pass && j < i));
    const from = left === -1 ? steps[i - 1].place : chains[left].at(-1)!;
    const to = reached === -1 ? steps[i].place : chains[reached][0];

    if (mode === "flight") {
      for (const points of greatCircle(from, to)) {
        pieces.push({ style: "dashed", points, by: mode, exact: true });
      }
    } else {
      const style = mode === "train" || mode === "ship" ? "dashed" : "solid";
      pieces.push({ style, points: [from, to], by: mode, exact: false });
    }
  }
  return pieces;
}
