import "server-only";

import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { stepLegs, steps, trips, tripTracks, type Trip, type TripTrack } from "@/db/schema";
import { recordChange } from "./changes";
import { buildRoute, type Line, type Point, type TravelMode } from "./route-geometry";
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
  const located = await locatedSteps(trip.id);
  const tracks = await listTracks(trip.id);
  const way = located.map((step, index) => {
    const known = index > 0 && step.road && step.roadKey === roadKey(step.mode, located[index - 1], step);
    return { place: point(step), mode: step.mode, road: known ? step.road : null };
  });
  return {
    lines: buildRoute(way, tracks.flatMap((track) => track.lines)),
    roads: way.some((step) => step.road !== null),
  };
}

type LocatedStep = {
  id: number;
  lat: number;
  lon: number;
  mode: TravelMode | null;
  road: Line | null;
  roadKey: string | null;
};

const point = (step: LocatedStep): Point => [step.lon, step.lat];

/** Published steps with a place in the order they happened, like `getSteps`. */
async function locatedSteps(tripId: number) {
  return (await db
    .select({
      id: steps.id,
      lat: steps.lat,
      lon: steps.lon,
      mode: stepLegs.mode,
      road: stepLegs.road,
      roadKey: stepLegs.roadKey,
    })
    .from(steps)
    .leftJoin(stepLegs, eq(stepLegs.stepId, steps.id))
    .where(
      and(eq(steps.tripId, tripId), eq(steps.published, true), isNotNull(steps.lat), isNotNull(steps.lon)),
    )
    .orderBy(asc(steps.occurredAt), asc(steps.id))) as LocatedStep[];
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
    .select({ stepId: stepLegs.stepId, mode: stepLegs.mode })
    .from(stepLegs)
    .innerJoin(steps, eq(steps.id, stepLegs.stepId))
    .where(eq(steps.tripId, tripId));
}

export async function getTravelMode(stepId: number): Promise<TravelMode | null> {
  const leg = await db.select().from(stepLegs).where(eq(stepLegs.stepId, stepId)).get();
  return leg?.mode ?? null;
}

/** How the travellers got to this step; null = not said. */
export async function setTravelMode(step: { id: number; tripId: number }, mode: TravelMode | null) {
  if (mode === (await getTravelMode(step.id))) return;
  if (mode === null) await db.delete(stepLegs).where(eq(stepLegs.stepId, step.id));
  else {
    await db
      .insert(stepLegs)
      .values({ stepId: step.id, mode })
      .onConflictDoUpdate({ target: stepLegs.stepId, set: { mode } });
  }
  await recordChange(step.tripId, "trip", step.tripId, "upsert");
}

// MARK: Roads

/** Names a road: a moved, added or deleted step makes it another one. */
function roadKey(mode: TravelMode | null, from: LocatedStep, to: LocatedStep) {
  return [mode, from.lat, from.lon, to.lat, to.lon].join(",");
}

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
  let found = false;
  for (let i = 1; i < located.length; i++) {
    const step = located[i];
    if (!step.mode || !followsRoads(step.mode)) continue;
    const key = roadKey(step.mode, located[i - 1], step);
    if (step.roadKey === key) continue;
    const road = await fetchRoad(step.mode, point(located[i - 1]), point(step));
    if (road === undefined) continue;
    // "No road" is remembered too, or every change would ask again.
    await db.update(stepLegs).set({ road, roadKey: key }).where(eq(stepLegs.stepId, step.id));
    found ||= road !== null;
  }
  if (found) await recordChange(tripId, "trip", tripId, "upsert");
}
