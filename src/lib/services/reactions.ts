import "server-only";

import type { Trip } from "@/db/schema";
import { isCommentableStep } from "@/lib/comments";
import { ServiceError } from "@/lib/errors";
import { createRateLimit } from "@/lib/rate-limit";
import { saveReaction } from "@/lib/reactions";
import { updateTrip } from "@/lib/trips";
import type { Reaction } from "@/lib/view-types";
import { requireTrip } from "./trips";

/** Generous – changing one's mind is fine, filling the table from a script isn't. */
const reactionsPerSender = createRateLimit("reaction-sender", { windowMs: 60_000, max: 60 });

export async function setShowReactions(tripId: number, showReactions: boolean) {
  const trip = await requireTrip(tripId);
  if (trip.showReactions !== showReactions) await updateTrip(tripId, { showReactions });
}

/** Sets or (null) takes back a reaction. The caller has checked access to the trip. */
export async function react(input: {
  trip: Trip;
  stepId: number;
  reactor: string;
  reaction: Reaction | null;
  /** Identifies the sender for the rate limit, e.g. the client IP. */
  clientKey: string;
}) {
  if (!input.trip.showReactions) throw new ServiceError("reactions_off");
  if (!(await isCommentableStep(input.stepId, input.trip.id))) {
    throw new ServiceError("step_not_found");
  }
  if (!reactionsPerSender.allow(input.clientKey)) throw new ServiceError("too_many_attempts");
  await saveReaction(input.stepId, input.reactor, input.reaction);
}
