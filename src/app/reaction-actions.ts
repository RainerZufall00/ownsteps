"use server";

import { headers } from "next/headers";
import { failure } from "@/lib/action-result";
import { getCurrentUser } from "@/lib/auth";
import { ServiceError } from "@/lib/errors";
import { clientAddress } from "@/lib/rate-limit";
import { getReactions, userReactor } from "@/lib/reactions";
import { reactionInput } from "@/lib/schemas";
import { react } from "@/lib/services/reactions";
import { requireTrip } from "@/lib/services/trips";
import { resolveTripAccess } from "@/lib/share";
import type { ViewReactions } from "@/lib/view-types";
import { webViewer } from "@/lib/views";
import { ensureVisitor } from "@/lib/visitor";

/**
 * Sets (or with null takes back) the caller's reaction to a step ([E23]) and
 * answers with the step's reactions as they are now. Guests prove access with
 * the link's token, like for comments; they need no name.
 */
export async function reactAction(input: {
  tripId: number;
  stepId: number;
  reaction: string | null;
  shareToken?: string;
}): Promise<{ error?: string; reactions?: ViewReactions }> {
  try {
    const parsed = input.reaction === null ? null : reactionInput.safeParse(input);
    if (parsed && !parsed.success) throw new ServiceError("invalid_request");
    const stepId = Number(input.stepId);

    const trip = await requireTrip(Number(input.tripId));
    const shareToken = typeof input.shareToken === "string" ? input.shareToken : null;
    const access = await resolveTripAccess(trip, shareToken);
    if (access.kind !== "owner" && access.kind !== "guest") throw new ServiceError("trip_not_found");

    const user = access.kind === "owner" ? await getCurrentUser() : null;
    const reactor = user ? userReactor(user.id) : webViewer(await ensureVisitor());
    await react({
      trip,
      stepId,
      reactor,
      reaction: parsed?.data?.reaction ?? null,
      clientKey: user ? reactor : clientAddress(await headers()),
    });

    // On the share page an author sees what readers see.
    const all = await getReactions(trip.id, reactor, { withPeople: Boolean(user) && !shareToken });
    return { reactions: all.get(stepId) ?? { counts: {}, mine: null } };
  } catch (error) {
    return failure(error);
  }
}
