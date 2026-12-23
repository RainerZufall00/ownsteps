import "server-only";

import { createReadStream } from "node:fs";
import { SaxesParser } from "saxes";
import { ServiceError } from "./errors";
import { meters, simplify, simplifyTo, type Line, type Point } from "./route-geometry";

/**
 * Reads GPX files from tracking apps. Only the line is kept: no times per
 * point, no heights, no waypoints. Read as a stream, because a long trip
 * recorded every second is a file of many megabytes.
 */

/** Points further apart than this weren't recorded in between (a flight, a dead battery). */
const GAP_M = 50_000;
/** Cut off at both ends of a file, so the map doesn't lead to a front door. */
const TRIM_M = 500;
/** Finer than the map ever shows. */
const TOLERANCE_M = 10;
const MAX_POINTS_PER_FILE = 5_000;

export type ParsedTrack = {
  lines: Line[];
  /** Unix ms, for the order of several files; null without times. */
  startedAt: number | null;
  endedAt: number | null;
};

/** Drops the points within `TRIM_M` of the first one – by distance, not length: a phone at rest wanders. */
function trimStart(lines: Line[]): Line[] {
  const home = lines[0]?.[0];
  if (!home) return [];
  for (let i = 0; i < lines.length; i++) {
    const away = lines[i].findIndex((point) => meters(home, point) > TRIM_M);
    if (away !== -1) return [lines[i].slice(away), ...lines.slice(i + 1)];
  }
  return [];
}

function reversed(lines: Line[]): Line[] {
  return lines.map((line) => [...line].reverse()).reverse();
}

export async function parseGpx(file: string, options: { trimEnds: boolean }): Promise<ParsedTrack> {
  const segments: { line: Line; recorded: boolean }[] = [];
  let startedAt: number | null = null;
  let endedAt: number | null = null;
  let inPoint = false;
  let time: string | null = null;

  const parser = new SaxesParser();
  // saxes calls this and carries on; throwing here ends the parsing below.
  parser.on("error", (error) => {
    throw error;
  });
  parser.on("opentag", ({ name, attributes }) => {
    // Some apps write a namespace prefix: <gpx:trkpt>.
    const tag = name.slice(name.indexOf(":") + 1);
    if (tag === "trkseg") segments.push({ line: [], recorded: true });
    else if (tag === "rte") segments.push({ line: [], recorded: false });
    else if (tag === "trkpt" || tag === "rtept") {
      inPoint = true;
      const { lat: rawLat, lon: rawLon } = attributes as Record<string, string>;
      const lat = Number.parseFloat(rawLat);
      const lon = Number.parseFloat(rawLon);
      const valid = Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
      // 0/0 is what a logger writes before it has a position.
      if (valid && (lat !== 0 || lon !== 0)) segments.at(-1)?.line.push([lon, lat]);
    } else if (tag === "time" && inPoint) time = "";
  });
  parser.on("text", (text) => {
    if (time !== null) time += text;
  });
  parser.on("closetag", ({ name }) => {
    const tag = name.slice(name.indexOf(":") + 1);
    if (tag === "trkpt" || tag === "rtept") inPoint = false;
    if (tag !== "time" || time === null) return;
    const at = Date.parse(time.trim());
    time = null;
    if (Number.isNaN(at)) return;
    startedAt = Math.min(startedAt ?? at, at);
    endedAt = Math.max(endedAt ?? at, at);
  });

  try {
    for await (const chunk of createReadStream(file, "utf8")) parser.write(chunk as string);
    parser.close();
  } catch {
    // Not XML, or cut off in the middle.
    throw new ServiceError("track_invalid");
  }

  let lines = segments.flatMap(({ line, recorded }) => (recorded ? splitAtGaps(line) : [line]));
  if (options.trimEnds) lines = reversed(trimStart(reversed(trimStart(lines))));
  lines = lines.map((line) => simplify(line, TOLERANCE_M)).filter((line) => line.length > 1);
  if (lines.length === 0) throw new ServiceError("track_invalid");
  return {
    lines: simplifyTo(lines, MAX_POINTS_PER_FILE, TOLERANCE_M * 2).map((line) => line.map(rounded)),
    startedAt,
    endedAt,
  };
}

function splitAtGaps(line: Line): Line[] {
  const lines: Line[] = [[]];
  line.forEach((point, index) => {
    if (index > 0 && meters(line[index - 1], point) > GAP_M) lines.push([]);
    lines.at(-1)!.push(point);
  });
  return lines;
}

/** Five decimals are a meter – the rest is noise that travels to every reader. */
export function rounded([lon, lat]: Point): Point {
  return [Math.round(lon * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5];
}
