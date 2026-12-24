"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { reactAction } from "@/app/reaction-actions";
import { useI18n } from "@/lib/i18n/client";
import type { Reaction, ViewReactions } from "@/lib/view-types";

const NONE: ViewReactions = { counts: {}, mine: null };

type Reactions = {
  of: (stepId: number) => ViewReactions;
  /** Tapping the reaction one already has takes it back. */
  toggle: (stepId: number, reaction: Reaction) => void;
  /** What went wrong the last time, by step. */
  errorOf: (stepId: number) => string | undefined;
};

const ReactionsContext = createContext<Reactions | null>(null);

/** Null while reactions are switched off for the trip. */
export function useReactions() {
  return useContext(ReactionsContext);
}

/** The step's reactions with the visitor's own one changed, until the server answers. */
function withMine(current: ViewReactions, mine: Reaction | null): ViewReactions {
  const counts = { ...current.counts };
  if (current.mine) counts[current.mine] = Math.max(0, (counts[current.mine] ?? 0) - 1);
  if (mine) counts[mine] = (counts[mine] ?? 0) + 1;
  return { ...current, counts, mine };
}

/**
 * The reactions of a trip ([E23]), held in one place: the desktop timeline,
 * the cards and the story show the same step and have to agree.
 */
export function ReactionsProvider({
  tripId,
  shareToken,
  initial,
  children,
}: {
  tripId: number;
  shareToken?: string;
  /** By step; undefined while they're switched off. */
  initial: Record<number, ViewReactions> | undefined;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [byStep, setByStep] = useState(initial ?? {});
  const [errors, setErrors] = useState<Record<number, string | undefined>>({});
  // The page was rendered again (a new comment, say): its numbers are newer.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setByStep(initial ?? {});
  }

  if (!initial) return children;

  async function toggle(stepId: number, reaction: Reaction) {
    const before = byStep[stepId] ?? NONE;
    const mine = before.mine === reaction ? null : reaction;
    setByStep((all) => ({ ...all, [stepId]: withMine(all[stepId] ?? NONE, mine) }));
    const answer = await reactAction({ tripId, stepId, reaction: mine, shareToken }).catch(
      () => null,
    );
    setErrors((all) => ({ ...all, [stepId]: answer ? answer.error : t.stepEditor.connectionLost }));
    setByStep((all) => ({ ...all, [stepId]: answer?.reactions ?? before }));
  }

  return (
    <ReactionsContext.Provider
      value={{
        of: (stepId) => byStep[stepId] ?? NONE,
        toggle: (stepId, reaction) => void toggle(stepId, reaction),
        errorOf: (stepId) => errors[stepId],
      }}
    >
      {children}
    </ReactionsContext.Provider>
  );
}
