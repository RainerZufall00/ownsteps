import "server-only";

import { ServiceError } from "@/lib/errors";
import { createRateLimit } from "@/lib/rate-limit";
import { getTripByShareToken } from "@/lib/share";
import {
  createViewerDevice,
  getViewerDevice,
  listViewerDevices,
  removeAllViewerDevices,
  removeViewerDevice,
} from "@/lib/tokens";
import { authorNameInput, parseInput } from "@/lib/schemas";
import { checkSharePassword } from "./share";
import { requireTrip } from "./trips";

/** Devices registered per address – no matter the password. */
const redeemsPerClient = createRateLimit("redeem-client", { windowMs: 60_000, max: 10 });

/** Accepts the full share link or just its token. */
function shareTokenFrom(shareLink: string) {
  const trimmed = shareLink.trim();
  const token = /\/s\/([^/?#]+)/.exec(trimmed)?.[1] ?? trimmed;
  try {
    return decodeURIComponent(token);
  } catch {
    // A cut-off link ("%E0%A4%A"): as it is, it matches no trip.
    return token;
  }
}

/**
 * Registers a reader's device for a trip ([D17]): no account, just a name.
 * Any number of people may redeem the same link; the share password, if
 * set, is asked once here and never again.
 */
export async function redeemViewer(
  input: { shareLink: string; password?: string; name: string; deviceName?: string },
  clientKey: string,
) {
  if (!redeemsPerClient.allow(clientKey)) throw new ServiceError("too_many_attempts");

  // The name readers comment under – the same rules as a guest's.
  const name = parseInput(authorNameInput, input.name);

  const trip = await getTripByShareToken(shareTokenFrom(input.shareLink));
  if (!trip) throw new ServiceError("share_link_invalid");
  // Same brakes as the web unlock: guessing through the app gains nothing.
  await checkSharePassword(trip, input.password ?? "", clientKey);

  const { token, device } = await createViewerDevice({
    trip,
    name,
    deviceName: input.deviceName?.trim() || null,
  });
  return { token, device, trip };
}

export async function viewersOf(tripId: number) {
  await requireTrip(tripId);
  return listViewerDevices(tripId);
}

export async function removeViewer(viewerId: number) {
  const device = Number.isInteger(viewerId) ? await getViewerDevice(viewerId) : null;
  if (!device) throw new ServiceError("viewer_not_found");
  await removeViewerDevice(viewerId);
  return device;
}

export async function removeAllViewers(tripId: number) {
  await requireTrip(tripId);
  await removeAllViewerDevices(tripId);
}
