import "server-only";

import { hashPassword } from "@/lib/auth";
import { ServiceError } from "@/lib/errors";
import type { Trip } from "@/db/schema";
import { deletePhoto, getPhoto } from "@/lib/photos";
import { parseInput, shareInput, tripInput } from "@/lib/schemas";
import { newShareToken } from "@/lib/share";
import { removeAllViewerDevices } from "@/lib/tokens";
import { createTrip, deleteTrip, getTrip, updateTrip } from "@/lib/trips";
import { setShowReactions } from "./reactions";
import { setShowRoute } from "./route";

/**
 * Trip use cases, shared by Server Actions and the REST API. Callers have
 * already established that the request is signed in – there are no roles
 * beyond that ([E2]).
 */

export async function requireTrip(tripId: number) {
  const trip = Number.isInteger(tripId) ? await getTrip(tripId) : null;
  if (!trip) throw new ServiceError("trip_not_found");
  return trip;
}

export async function createTripFor(userId: number, raw: unknown) {
  const input = parseInput(tripInput, raw);
  return createTrip({ ...input, userId });
}

export async function updateTripDetails(tripId: number, raw: unknown) {
  await requireTrip(tripId);
  const input = parseInput(tripInput, raw);
  await updateTrip(tripId, input);
}

/**
 * Deletes the trip including its photos – but only when the title was typed
 * in as confirmation. A single misclick must not be able to wipe out a trip.
 */
export async function deleteTripConfirmed(tripId: number, confirmTitle: string) {
  const trip = await requireTrip(tripId);
  if (confirmTitle.trim() !== trip.title.trim()) {
    throw new ServiceError("trip_delete_confirmation", { title: trip.title });
  }
  await deleteTrip(tripId);
}

/**
 * Deletes the trip including its photos, without a typed title: the app asks
 * for it itself before calling (`DELETE /api/v1/trips/{id}`).
 */
export async function removeTrip(tripId: number) {
  await requireTrip(tripId);
  await deleteTrip(tripId);
}

/** Only photos of the same trip can become its cover. */
export async function setCoverPhoto(tripId: number, photoId: number) {
  const trip = await requireTrip(tripId);
  const photo = Number.isInteger(photoId) ? await getPhoto(photoId) : null;
  if (!photo || photo.tripId !== tripId) throw new ServiceError("photo_not_found");
  await switchCover(trip, photoId);
}

/**
 * Points the trip at a new cover. A separately uploaded old cover belongs to
 * no step and nothing else refers to it – it goes, files included, instead
 * of piling up unseen in `uploads/`.
 */
export async function switchCover(trip: Trip, photoId: number) {
  await updateTrip(trip.id, { coverPhotoId: photoId });
  if (!trip.coverPhotoId || trip.coverPhotoId === photoId) return;
  const old = await getPhoto(trip.coverPhotoId);
  if (old?.stepId === null) await deletePhoto(old.id);
}

export async function updateSharing(tripId: number, raw: unknown) {
  await requireTrip(tripId);
  const input = parseInput(shareInput, raw);

  const patch: Parameters<typeof updateTrip>[1] = { shareEnabled: input.enabled };
  if (input.removePassword) {
    patch.sharePasswordHash = null;
  } else if (input.password) {
    patch.sharePasswordHash = await hashPassword(input.password);
  }
  await updateTrip(tripId, patch);
  // A new password is meant to shut people out – the app's readers too,
  // who never typed it ([D17]). Browsers already lose their unlock cookie.
  if (input.password && !input.removePassword) await removeAllViewerDevices(tripId);
}

/**
 * Partial update for the API: fields that aren't sent keep their value. The
 * share password isn't part of it – that stays in the web UI ([D21]).
 */
export async function patchTrip(
  tripId: number,
  patch: {
    title?: string;
    summary?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    shareEnabled?: boolean;
    showRoute?: boolean;
    showReactions?: boolean;
  },
) {
  const trip = await requireTrip(tripId);
  await updateTripDetails(tripId, {
    title: patch.title ?? trip.title,
    summary: patch.summary === undefined ? trip.summary : patch.summary,
    startDate: patch.startDate === undefined ? trip.startDate : patch.startDate,
    endDate: patch.endDate === undefined ? trip.endDate : patch.endDate,
  });
  if (patch.shareEnabled !== undefined && patch.shareEnabled !== trip.shareEnabled) {
    await updateTrip(tripId, { shareEnabled: patch.shareEnabled });
  }
  if (patch.showRoute !== undefined) await setShowRoute(tripId, patch.showRoute);
  if (patch.showReactions !== undefined) await setShowReactions(tripId, patch.showReactions);
  return requireTrip(tripId);
}

/**
 * Creates a new link – the old one stops working afterwards, and so do the
 * devices that followed the trip through it ([D17]).
 */
export async function rotateShareToken(tripId: number) {
  await requireTrip(tripId);
  const shareToken = newShareToken();
  await updateTrip(tripId, { shareToken });
  await removeAllViewerDevices(tripId);
  return shareToken;
}
