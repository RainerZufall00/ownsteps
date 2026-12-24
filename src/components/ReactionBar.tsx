"use client";

import { useI18n } from "@/lib/i18n/client";
import { plural } from "@/lib/i18n/text";
import { REACTION_EMOJI, REACTIONS } from "@/lib/view-types";
import { useReactions } from "./reactions-context";

/** The four reactions to a step, one tap each ([E23]). */
export default function ReactionBar({
  stepId,
  onPhoto = false,
  className = "",
}: {
  stepId: number;
  /** White on glass, over a story's picture. */
  onPhoto?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const reactions = useReactions();
  if (!reactions) return null;
  const { counts, mine } = reactions.of(stepId);
  const error = reactions.errorOf(stepId);

  return (
    <div className={className}>
      <div role="group" aria-label={t.reactions.heading} className="flex flex-wrap gap-2">
        {REACTIONS.map((reaction) => {
          const count = counts[reaction] ?? 0;
          const pressed = mine === reaction;
          const look = onPhoto
            ? pressed
              ? "border-white bg-white/35"
              : "border-white/20 bg-white/15"
            : pressed
              ? "border-accent bg-accent-soft text-accent"
              : "border-line bg-surface text-ink-soft hover:border-ink-faint";
          return (
            <button
              key={reaction}
              type="button"
              aria-pressed={pressed}
              aria-label={`${t.reactions.names[reaction]}, ${plural(t.reactions.count, count)}`}
              title={t.reactions.names[reaction]}
              onClick={() => reactions.toggle(stepId, reaction)}
              className={`inline-flex h-10 min-w-12 items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition active:scale-95 ${look} ${onPhoto ? "backdrop-blur" : ""}`}
            >
              <span aria-hidden="true" className="text-[17px] leading-none">
                {REACTION_EMOJI[reaction]}
              </span>
              {count > 0 && <span aria-hidden="true">{count}</span>}
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className={`mt-2 text-sm ${onPhoto ? "text-white" : "font-medium text-accent"}`}>
          {error}
        </p>
      )}
    </div>
  );
}

/** Who reacted – only authors get to know. */
export function ReactionPeople({ stepId }: { stepId: number }) {
  const { t } = useI18n();
  const people = useReactions()?.of(stepId).people;
  if (!people?.length) return null;

  const groups = REACTIONS.flatMap((reaction) => {
    const some = people.filter((person) => person.reaction === reaction);
    if (some.length === 0) return [];
    const names = some.flatMap((person) => person.name ?? []);
    const visitors = some.length - names.length;
    if (visitors > 0) names.push(plural(t.reactions.visitor, visitors));
    return [{ reaction, names: names.join(", ") }];
  });

  return (
    <p className="mt-2 text-[13px] text-ink-soft">
      {groups.map(({ reaction, names }) => (
        <span key={reaction} className="mr-3 inline-block">
          <span role="img" aria-label={t.reactions.names[reaction]}>
            {REACTION_EMOJI[reaction]}
          </span>{" "}
          {names}
        </span>
      ))}
    </p>
  );
}

/** How many reacted, for a step's card. */
export function ReactionCount({ stepId }: { stepId: number }) {
  const { t } = useI18n();
  const reactions = useReactions();
  if (!reactions) return null;
  const { counts } = reactions.of(stepId);
  const given = REACTIONS.filter((reaction) => counts[reaction]);
  if (given.length === 0) return null;
  const total = given.reduce((sum, reaction) => sum + (counts[reaction] ?? 0), 0);

  return (
    <span className="inline-flex items-center gap-1">
      <span className="sr-only">{plural(t.reactions.count, total)}</span>
      <span aria-hidden="true">
        {given.map((reaction) => REACTION_EMOJI[reaction]).join("")} {total}
      </span>
    </span>
  );
}
