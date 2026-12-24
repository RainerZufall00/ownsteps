"use client";

import { useState, useTransition } from "react";
import FormFeedback from "@/components/FormFeedback";
import { useI18n } from "@/lib/i18n/client";
import { setShowReactionsAction } from "../../../actions";

/** The trip's switch for reactions ([E23]). */
export default function ReactionSettings({
  tripId,
  showReactions,
}: {
  tripId: number;
  showReactions: boolean;
}) {
  const { t } = useI18n();
  const [enabled, setEnabled] = useState(showReactions);
  const [error, setError] = useState<string>();
  const [switching, startSwitching] = useTransition();

  function toggle() {
    const next = !enabled;
    setEnabled(next);
    startSwitching(async () => {
      const { error } = await setShowReactionsAction(tripId, next);
      setError(error);
      if (error) setEnabled(!next);
    });
  }

  return (
    <>
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={enabled}
          disabled={switching}
          onChange={toggle}
          className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]"
        />
        <span>
          <span className="block font-medium">{t.reactions.toggle}</span>
          <span className="block text-[14px] text-ink-soft">{t.reactions.toggleHint}</span>
        </span>
      </label>
      <FormFeedback error={error} />
    </>
  );
}
