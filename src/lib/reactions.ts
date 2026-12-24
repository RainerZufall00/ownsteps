import "server-only";

import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { stepReactions, steps, users, viewerDevices } from "@/db/schema";
import type { Reaction, ViewReactions } from "./view-types";

/**
 * Who reacted how to which step ([E23]). A person is a key: an account, or a
 * reader as in `views.ts` (`deviceViewer`, `webViewer`).
 */
export function userReactor(userId: number) {
  return `user:${userId}`;
}

/** One reaction per person and step: a new one replaces the old, null takes it back. */
export async function saveReaction(stepId: number, reactor: string, reaction: Reaction | null) {
  if (reaction === null) {
    await db
      .delete(stepReactions)
      .where(and(eq(stepReactions.stepId, stepId), eq(stepReactions.reactor, reactor)));
    return;
  }
  await db
    .insert(stepReactions)
    .values({ stepId, reactor, reaction })
    .onConflictDoUpdate({
      target: [stepReactions.stepId, stepReactions.reactor],
      set: { reaction },
    });
}

/** Reactions by step; steps nobody reacted to are missing. */
export async function getReactions(
  tripId: number,
  /** Whose own reaction to mark; null for a visitor without a cookie. */
  reactor: string | null,
  options: { withPeople: boolean },
): Promise<Map<number, ViewReactions>> {
  const rows = await db
    .select({
      stepId: stepReactions.stepId,
      reactor: stepReactions.reactor,
      reaction: stepReactions.reaction,
    })
    .from(stepReactions)
    .innerJoin(steps, eq(steps.id, stepReactions.stepId))
    .where(and(eq(steps.tripId, tripId), eq(steps.published, true)))
    // The time is only good to the second; the row number keeps the order.
    .orderBy(asc(stepReactions.createdAt), sql`${stepReactions}.rowid`);

  const names = options.withPeople ? await reactorNames(rows.map((row) => row.reactor)) : null;
  const byStep = new Map<number, ViewReactions>();
  for (const row of rows) {
    let step = byStep.get(row.stepId);
    if (!step) {
      step = { counts: {}, mine: null, ...(names ? { people: [] } : {}) };
      byStep.set(row.stepId, step);
    }
    step.counts[row.reaction] = (step.counts[row.reaction] ?? 0) + 1;
    if (row.reactor === reactor) step.mine = row.reaction;
    step.people?.push({ reaction: row.reaction, name: names?.get(row.reactor) ?? null });
  }
  return byStep;
}

/** Looked up when shown, so a new name reaches old reactions too. */
async function reactorNames(reactors: string[]) {
  const ids = (kind: string) => [
    ...new Set(
      reactors
        .filter((reactor) => reactor.startsWith(`${kind}:`))
        .map((reactor) => Number(reactor.slice(kind.length + 1))),
    ),
  ];
  const accounts = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(inArray(users.id, ids("user")));
  const devices = await db
    .select({ id: viewerDevices.id, name: viewerDevices.name })
    .from(viewerDevices)
    .where(inArray(viewerDevices.id, ids("device")));
  return new Map<string, string>([
    ...accounts.map(({ id, name }) => [`user:${id}`, name] as const),
    ...devices.map(({ id, name }) => [`device:${id}`, name] as const),
  ]);
}
