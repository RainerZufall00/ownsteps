import "server-only";

import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { stepLegs, steps, trips, tripTracks, type Trip, type TripTrack } from "@/db/schema";
import { recordChange } from "./changes";
import {
  buildRoute,
  lengthOf,
  routePieces,
  type Line,
  type Point,
  type RoutePiece,
  type RouteStep,
  type TravelLeg,
  type TravelMode,
} from "./route-geometry";
import { fetchRoad, followsRoads, routingEnabled } from "./routing";
import type { ViewRoute } from "./view-types";

/**
 * The way through a trip ([E22]): imported tracks, the means of travel
 * between steps, and the roads found for them. Changes are logged as changes
 * of the trip – apps already installed don't know another entity.
 */

const NO_ROUTE: ViewRoute = { lines: [], roads: false };

export async function getRoute(trip: Pick<Trip, "id" | "showRoute">): Promise<ViewRoute> {
  if (!trip.showRoute) return NO_ROUTE;
  const stops = stopsOf(await locatedSteps(trip.id));
  const tracks = await listTracks(trip.id);
  return {
    lines: buildRoute(stops, tracks.flatMap((track) => track.lines)),
    roads: stops.some((stop) => stop.road !== null),
  };
}

export type Distance = {
  meters: number;
  /** Some of it is only a straight line: nobody knows the real way there. */
  estimated: boolean;
  /** Longest first; null is a stretch without a means of travel. Empty while the way isn't shown. */
  byMode: { by: TravelMode | "track" | null; meters: number }[];
};

/**
 * How far the trip went. While its way isn't shown, only straight lines
 * between the steps count: tracks and means of travel stay private.
 */
export async function getDistance(trip: Pick<Trip, "id" | "showRoute">): Promise<Distance> {
  const located = await locatedSteps(trip.id);
  if (!trip.showRoute) {
    const total = lengthOf(located.map((step): Point => [step.lon, step.lat]));
    return { meters: total, estimated: total > 0, byMode: [] };
  }
  const tracks = await listTracks(trip.id);
  const pieces = routePieces(stopsOf(located), tracks.flatMap((track) => track.lines));
  const byMode = new Map<RoutePiece["by"], number>();
  for (const { by, points } of pieces) byMode.set(by, (byMode.get(by) ?? 0) + lengthOf(points));
  return {
    meters: [...byMode.values()].reduce((sum, value) => sum + value, 0),
    estimated: pieces.some((piece) => !piece.exact && lengthOf(piece.points) > 0),
    byMode: [...byMode]
      .map(([by, value]) => ({ by, meters: value }))
      .filter((entry) => entry.meters > 0)
      .sort((a, b) => b.meters - a.meters),
  };
}

type LocatedStep = {
  id: number;
  lat: number;
  lon: number;
  legs: TravelLeg[] | null;
  roads: Record<string, Line | null> | null;
};

/** Published steps with a place in the order they happened, like `getSteps`. */
async function locatedSteps(tripId: number) {
  return (await db
    .select({
      id: steps.id,
      lat: steps.lat,
      lon: steps.lon,
      legs: stepLegs.legs,
      roads: stepLegs.roads,
    })
    .from(steps)
    .leftJoin(stepLegs, eq(stepLegs.stepId, steps.id))
    .where(
      and(eq(steps.tripId, tripId), eq(steps.published, true), isNotNull(steps.lat), isNotNull(steps.lon)),
    )
    .orderBy(asc(steps.occurredAt), asc(steps.id))) as LocatedStep[];
}

/** `roadKey` names the road to look for – mode and both places – or is null. */
type Stop = RouteStep & { stepId: number; roadKey: string | null };

/** The steps and the places to change between them, one after the other. */
function stopsOf(located: LocatedStep[]): Stop[] {
  const stops: Stop[] = [];
  for (const step of located) {
    for (const { mode = null, to } of step.legs ?? [{} as TravelLeg]) {
      const place: Point = to ? [to.lon, to.lat] : [step.lon, step.lat];
      const from = stops.at(-1)?.place;
      const roadKey = from && mode && followsRoads(mode) ? [mode, ...from, ...place].join(",") : null;
      const road = (roadKey && step.roads?.[roadKey]) || null;
      stops.push({ stepId: step.id, place, mode, road, roadKey, change: to !== undefined });
    }
  }
  return stops;
}

// MARK: Tracks

/** In the order they were recorded; files without times come last. */
export async function listTracks(tripId: number): Promise<TripTrack[]> {
  return db
    .select()
    .from(tripTracks)
    .where(eq(tripTracks.tripId, tripId))
    .orderBy(sql`${tripTracks.startedAt} is null`, asc(tripTracks.startedAt), asc(tripTracks.id));
}

export async function addTrack(input: typeof tripTracks.$inferInsert) {
  const [track] = await db.insert(tripTracks).values(input).returning();
  await recordChange(track.tripId, "trip", track.tripId, "upsert");
  return track;
}

/** Returns the deleted track, or null if there was none. */
export async function deleteTrack(trackId: number) {
  const [track] = await db.delete(tripTracks).where(eq(tripTracks.id, trackId)).returning();
  if (track) await recordChange(track.tripId, "trip", track.tripId, "upsert");
  return track ?? null;
}

// MARK: Means of travel

export async function listLegs(tripId: number) {
  return db
    .select({ stepId: stepLegs.stepId, legs: stepLegs.legs })
    .from(stepLegs)
    .innerJoin(steps, eq(steps.id, stepLegs.stepId))
    .where(eq(steps.tripId, tripId));
}

export async function getLegs(stepId: number): Promise<TravelLeg[]> {
  const row = await db.select().from(stepLegs).where(eq(stepLegs.stepId, stepId)).get();
  return row?.legs ?? [];
}

/** How the travellers got to this step; empty = not said. */
export async function setLegs(step: { id: number; tripId: number }, legs: TravelLeg[]) {
  // The last leg ends at the step. One leg without a mode says nothing.
  const said = legs.map((leg, i) => (i < legs.length - 1 ? leg : { mode: leg.mode }));
  if (said.length === 1 && !said[0].mode) said.pop();
  if (JSON.stringify(said) === JSON.stringify(await getLegs(step.id))) return;

  if (said.length === 0) await db.delete(stepLegs).where(eq(stepLegs.stepId, step.id));
  else {
    await db
      .insert(stepLegs)
      .values({ stepId: step.id, legs: said })
      .onConflictDoUpdate({ target: stepLegs.stepId, set: { legs: said } });
  }
  await recordChange(step.tripId, "trip", step.tripId, "upsert");
}

// MARK: Roads

type Job = { again: boolean; done: Promise<void> };
const globalForRoads = globalThis as unknown as { __ownstepsRoadJobs?: Map<number, Job> };
const jobs = (globalForRoads.__ownstepsRoadJobs ??= new Map());

/**
 * Looks up the roads of a trip that are missing or no longer fit. Runs once
 * per trip at a time – called again meanwhile, it goes over the trip again.
 * Never fails: without a road the map draws a straight line.
 */
export function refreshRoads(tripId: number): Promise<void> {
  const running = jobs.get(tripId);
  if (running) {
    running.again = true;
    return running.done;
  }
  const job: Job = { again: false, done: Promise.resolve() };
  jobs.set(tripId, job);
  job.done = (async () => {
    try {
      do {
        job.again = false;
        await lookUpRoads(tripId);
      } while (job.again);
    } catch (error) {
      console.error("[route] looking up roads failed", error);
    } finally {
      jobs.delete(tripId);
    }
  })();
  return job.done;
}

async function lookUpRoads(tripId: number) {
  if (!routingEnabled()) return;
  const trip = await db.select({ on: trips.showRoute }).from(trips).where(eq(trips.id, tripId)).get();
  if (!trip?.on) return;

  const located = await locatedSteps(tripId);
  const stops = stopsOf(located);
  let found = false;
  for (const step of located) {
    const wanted = [...stops.entries()].filter(([, stop]) => stop.stepId === step.id && stop.roadKey);
    // Only the roads still wanted: those from before a change of plans go.
    const roads = Object.fromEntries(
      Object.entries(step.roads ?? {}).filter(([key]) => wanted.some(([, stop]) => stop.roadKey === key)),
    );
    for (const [i, { mode, place, roadKey }] of wanted) {
      if (roadKey! in roads) continue;
      const road = await fetchRoad(mode!, stops[i - 1].place, place);
      if (road === undefined) continue;
      // "No road" is remembered too, or every change would ask again.
      roads[roadKey!] = road;
      await db.update(stepLegs).set({ roads }).where(eq(stepLegs.stepId, step.id));
      found ||= road !== null;
    }
  }
  if (found) await recordChange(tripId, "trip", tripId, "upsert");
}
