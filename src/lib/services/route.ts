import "server-only";

import { ServiceError } from "@/lib/errors";
import { parseGpx } from "@/lib/gpx";
import { MAX_TRACK_BYTES, MAX_TRACKS, TRACK_NAME_MAX_LENGTH } from "@/lib/limits";
import type { UploadedFile } from "@/lib/multipart";
import { addTrack, deleteTrack, listTracks, refreshRoads } from "@/lib/route";
import { touchTrip, updateTrip } from "@/lib/trips";
import { requireTrip } from "./trips";

/** Use cases around the way on the map ([E22]), shared by web and API. */

/** Longest a save waits for the routing service; the road then follows later. */
const ROAD_WAIT_MS = 4_000;

export async function setShowRoute(tripId: number, showRoute: boolean) {
  const trip = await requireTrip(tripId);
  if (trip.showRoute === showRoute) return;
  await updateTrip(tripId, { showRoute });
  if (showRoute) await roadsSoon(tripId);
}

/** Looks up missing roads, but doesn't keep anyone waiting for a slow service. */
export async function roadsSoon(tripId: number) {
  let timer: NodeJS.Timeout | undefined;
  const patience = new Promise<void>((resolve) => (timer = setTimeout(resolve, ROAD_WAIT_MS)));
  await Promise.race([refreshRoads(tripId), patience]);
  clearTimeout(timer);
}

export async function importTrack(
  tripId: number,
  userId: number,
  file: UploadedFile,
  options: { trimEnds: boolean },
) {
  await requireTrip(tripId);
  if (file.size > MAX_TRACK_BYTES) throw new ServiceError("track_too_large");
  if ((await listTracks(tripId)).length >= MAX_TRACKS) throw new ServiceError("track_limit");
  const track = await parseGpx(file.path, options);
  const added = await addTrack({
    ...track,
    tripId,
    name: file.name.slice(0, TRACK_NAME_MAX_LENGTH),
    createdBy: userId,
  });
  await touchTrip(tripId);
  return added;
}

export async function removeTrack(trackId: number) {
  const track = Number.isInteger(trackId) ? await deleteTrack(trackId) : null;
  if (!track) throw new ServiceError("track_not_found");
  return track;
}
