import "server-only";

import type { Trip } from "@/db/schema";
import { refreshCountries } from "./countries";
import { fromDateInput, tripDay } from "./format";
import { getReactions } from "./reactions";
import { getDistance, type Distance } from "./route";
import { meters, type Point } from "./route-geometry";
import { getSteps, type StepWithPhotos } from "./trips";

/** A trip in numbers ([E26]). Steps are named by their IDs; whoever shows it has them. */
export type Recap = {
  days: number | null;
  /** ISO codes in the order the countries were reached. */
  countries: string[];
  places: number;
  photos: number;
  videos: number;
  distance: Distance;
  /** Both in a straight line; null when the trip stayed in one place. */
  farthest: { stepId: number; meters: number } | null;
  longestLeg: { fromStepId: number; stepId: number; meters: number } | null;
  favourite: { stepId: number; reactions: number } | null;
};

/** Steps closer together than this are the same place to a recap. */
const SAME_PLACE_M = 1_000;
/** How long a page waits for missing countries. The next visit has the rest. */
const PATIENCE_MS = 2_000;

export async function getRecap(
  trip: Pick<Trip, "id" | "startDate" | "endDate" | "showRoute" | "showReactions">,
): Promise<{ recap: Recap; steps: StepWithPhotos[] }> {
  await Promise.race([
    refreshCountries(trip.id),
    new Promise((resolve) => setTimeout(resolve, PATIENCE_MS).unref()),
  ]);
  const steps = await getSteps(trip.id);
  const photos = steps.flatMap((step) => step.photos);
  const videos = photos.filter((photo) => photo.mediaType === "video").length;
  const recap: Recap = {
    days: countDays(trip, steps),
    countries: [...new Set(steps.flatMap((step) => step.countryCode ?? []))],
    places: new Set(steps.flatMap((step) => step.placeName ?? [])).size,
    photos: photos.length - videos,
    videos,
    distance: await getDistance(trip),
    ...stretches(steps),
    favourite: trip.showReactions ? await findFavourite(trip.id, steps) : null,
  };
  return { recap, steps };
}

/** By the dates set for the trip, else by its steps. A trip still going on counts up to its last step. */
function countDays(trip: Pick<Trip, "startDate" | "endDate">, steps: StepWithPhotos[]) {
  const lastStep = steps.at(-1)?.occurredAt ?? null;
  const first = fromDateInput(trip.startDate) ?? steps[0]?.occurredAt ?? null;
  const end = fromDateInput(trip.endDate);
  const last = end !== null && end <= Date.now() ? end : lastStep;
  return first === null || last === null || last < first ? null : tripDay(first, last);
}

function stretches(steps: StepWithPhotos[]): Pick<Recap, "farthest" | "longestLeg"> {
  const located = steps.flatMap(({ id, lat, lon }) =>
    lat === null || lon === null ? [] : [{ id, place: [lon, lat] as Point }],
  );
  let farthest: Recap["farthest"] = null;
  let longestLeg: Recap["longestLeg"] = null;
  for (let i = 1; i < located.length; i++) {
    const { id, place } = located[i];
    const fromStart = meters(located[0].place, place);
    if (fromStart > (farthest?.meters ?? SAME_PLACE_M)) farthest = { stepId: id, meters: fromStart };
    const leg = meters(located[i - 1].place, place);
    if (leg > (longestLeg?.meters ?? SAME_PLACE_M)) {
      longestLeg = { fromStepId: located[i - 1].id, stepId: id, meters: leg };
    }
  }
  return { farthest, longestLeg };
}

/** The first of the steps with the most reactions. */
async function findFavourite(tripId: number, steps: StepWithPhotos[]) {
  const reactions = await getReactions(tripId, null, { withPeople: false });
  let favourite: Recap["favourite"] = null;
  for (const { id } of steps) {
    const count = Object.values(reactions.get(id)?.counts ?? {}).reduce((sum, value) => sum + value, 0);
    if (count > (favourite?.reactions ?? 0)) favourite = { stepId: id, reactions: count };
  }
  return favourite;
}
