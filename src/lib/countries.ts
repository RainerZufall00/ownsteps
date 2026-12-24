import "server-only";

import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/db";
import { steps } from "@/db/schema";
import { geocodingEnabled, reverseGeocode } from "./geocode";
import { setCountryCode } from "./trips";

/**
 * Countries of steps that have none yet, for the recap ([E26]): a place set by
 * hand comes without. Looked up in the background, one after the other.
 */
const RETRY_MS = 24 * 60 * 60 * 1000;

const globalForCountries = globalThis as unknown as {
  __ownstepsCountries?: { jobs: Map<number, Promise<void>>; without: Map<string, number> };
};
/** `without`: places no country was found for (at sea, service down) and when. */
const { jobs, without } = (globalForCountries.__ownstepsCountries ??= { jobs: new Map(), without: new Map() });

/** Runs once per trip at a time and never fails. */
export function refreshCountries(tripId: number): Promise<void> {
  const running = jobs.get(tripId);
  if (running) return running;
  if (!geocodingEnabled()) return Promise.resolve();
  const job = lookUp(tripId)
    .catch((error) => console.error("[recap] looking up countries failed", error))
    .finally(() => jobs.delete(tripId));
  jobs.set(tripId, job);
  return job;
}

async function lookUp(tripId: number) {
  const missing = await db
    .select({ id: steps.id, lat: steps.lat, lon: steps.lon })
    .from(steps)
    .where(
      and(
        eq(steps.tripId, tripId),
        eq(steps.published, true),
        isNull(steps.countryCode),
        isNotNull(steps.lat),
        isNotNull(steps.lon),
      ),
    );
  /** Several steps in one place ask once. */
  const found = new Map<string, string>();
  for (const step of missing) {
    const key = `${step.lat},${step.lon}`;
    if ((without.get(key) ?? 0) > Date.now() - RETRY_MS) continue;
    const code = found.get(key) ?? (await reverseGeocode(step.lat!, step.lon!)).countryCode;
    if (code) {
      found.set(key, code);
      await setCountryCode(step, code);
    } else without.set(key, Date.now());
  }
}
