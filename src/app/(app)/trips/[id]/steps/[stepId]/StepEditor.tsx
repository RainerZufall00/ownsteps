"use client";

import Link from "next/link";
import { startTransition, useActionState, useRef, useState } from "react";
import BackLink from "@/components/BackLink";
import FormFeedback from "@/components/FormFeedback";
import { CloseIcon, PlusIcon } from "@/components/icons";
import SubmitButton from "@/components/SubmitButton";
import { useDragSort } from "@/components/useDragSort";
import { useI18n } from "@/lib/i18n/client";
import { fill } from "@/lib/i18n/text";
import type { MapStyleConfig } from "@/lib/map";
import type { TravelLeg } from "@/lib/route-geometry";
import type { UploadResult, ViewPhoto, ViewStep } from "@/lib/view-types";
import { deleteStepAction, saveStepAction, type ActionState } from "@/app/(app)/actions";
import EditorPhoto from "./EditorPhoto";
import PlaceField, { type Place } from "./PlaceField";
import TravelLegs from "./TravelLegs";
import { useMediaUpload } from "./useMediaUpload";

type EditorStep = Omit<ViewStep, "comments" | "occurredAt"> & {
  tripId: number;
  published: boolean;
  occurredDate: string;
};

const initial: ActionState = {};

export default function StepEditor({
  step,
  mapStyle,
  legs,
}: {
  step: EditorStep;
  mapStyle: MapStyleConfig;
  /** Null while the trip doesn't show its real way ([E22]). */
  legs: TravelLeg[] | null;
}) {
  const [state, action] = useActionState(saveStepAction, initial);
  const { t } = useI18n();
  const [photos, setPhotos] = useState<ViewPhoto[]>(step.photos);
  const [place, setPlace] = useState<Place>({
    name: step.placeName ?? "",
    lat: step.lat,
    lon: step.lon,
  });
  const [occurredDate, setOccurredDate] = useState(step.occurredDate);
  const dateTouched = useRef(false);
  const [coverSetFor, setCoverSetFor] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const { upload, progress, percent, problems, dismissProblems } = useMediaUpload(step.id, (result: UploadResult) => {
    setPhotos((current) => [...current, ...result.photos]);
    // The first hit with GPS determines the step's place.
    const { derived } = result;
    setPlace((current) =>
      derived.lat !== null && current.lat === null
        ? { name: derived.placeName ?? current.name, lat: derived.lat, lon: derived.lon }
        : current,
    );
    // The capture date too, unless someone already picked one themselves.
    if (derived.occurredDate && !dateTouched.current) setOccurredDate(derived.occurredDate);
  });

  const sort = useDragSort((from, to) =>
    setPhotos((current) => {
      const next = current.toSpliced(from, 1);
      next.splice(to, 0, current[from]);
      return next;
    }),
  );

  async function uploadPicked(files: File[]) {
    await upload(files);
    if (fileInput.current) fileInput.current.value = "";
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pb-40 pt-5">
      <div className="mb-5 flex items-center justify-between">
        <BackLink href={`/trips/${step.tripId}`}>{t.stepEditor.back}</BackLink>

        {step.published && (
          <form action={deleteStepAction}>
            <input type="hidden" name="stepId" value={step.id} />
            <button
              type="submit"
              className="text-sm font-medium text-ink-faint transition hover:text-accent"
            >
              {t.stepEditor.delete}
            </button>
          </form>
        )}
      </div>

      <h1 className="text-[26px] font-bold leading-tight tracking-tight">
        {step.published ? t.stepEditor.editHeading : t.stepEditor.newHeading}
      </h1>
      <p className="mt-1.5 text-[15px] text-ink-soft">
        {t.stepEditor.intro}
      </p>

      {/* The photos sit inside the form so the captions are saved together
          with the step. The images themselves are already stored on upload. */}
      <form
        action={action}
        onSubmit={(event) => {
          // Left to React, the form is emptied afterwards – also when the
          // server refused, and what was written would be gone.
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          startTransition(() => action(data));
        }}
        className="mt-6 space-y-5"
      >
        <input type="hidden" name="stepId" value={step.id} />
        <input type="hidden" name="lat" value={place.lat ?? ""} />
        <input type="hidden" name="lon" value={place.lon ?? ""} />

        <section>
          <h2 className="label">{t.stepEditor.photos}</h2>

          {photos.length > 0 && (
            <ul className="mb-2 space-y-2">
              {photos.map((photo, index) => (
                <EditorPhoto
                  key={photo.id}
                  photo={photo}
                  index={index}
                  count={photos.length}
                  sort={sort}
                  tripId={step.tripId}
                  isCover={coverSetFor === photo.id}
                  onCoverSet={() => setCoverSetFor(photo.id)}
                  onRemoved={() => setPhotos((current) => current.filter((p) => p.id !== photo.id))}
                />
              ))}
            </ul>
          )}
          {photos.length > 1 && (
            <p className="mb-3 px-1 text-[13px] text-ink-soft">{t.stepEditor.sortHint}</p>
          )}

          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={progress !== null}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line py-4 text-sm font-semibold text-ink-faint transition hover:border-accent hover:text-accent disabled:opacity-50"
          >
            <PlusIcon className="h-5 w-5" strokeWidth={2} />
            {t.stepEditor.addMedia}
          </button>

          <input
            ref={fileInput}
            type="file"
            accept="image/*,video/*"
            multiple
            className="hidden"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              void uploadPicked(files);
            }}
          />

          {progress && (
            <div className="mt-3">
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-200"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <p className="mt-1.5 text-[13px] text-ink-soft">
                {progress.hint ??
                  fill(t.stepEditor.progress, { done: progress.done, total: progress.total })}
              </p>
            </div>
          )}

          {problems.length > 0 && (
            <div className="mt-3 flex items-start gap-3 rounded-2xl bg-accent-soft px-4 py-3 text-[13px] text-accent">
              <ul className="min-w-0 flex-1 space-y-1 break-words">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
              <button
                type="button"
                onClick={dismissProblems}
                aria-label={t.common.close}
                className="-m-2 shrink-0 p-2"
              >
                <CloseIcon />
              </button>
            </div>
          )}
        </section>

        <div>
          <label className="label" htmlFor="body">
            {t.stepEditor.bodyLabel}
          </label>
          <textarea
            id="body"
            name="body"
            defaultValue={step.body}
            rows={8}
            className="field resize-y leading-relaxed"
            placeholder={t.stepEditor.bodyPlaceholder}
          />
        </div>

        <div>
          <label className="label" htmlFor="occurredDate">
            {t.stepEditor.date}
          </label>
          <input
            id="occurredDate"
            name="occurredDate"
            type="date"
            value={occurredDate}
            onChange={(event) => {
              dateTouched.current = true;
              setOccurredDate(event.target.value);
            }}
            className="field"
          />
        </div>

        <PlaceField
          place={place}
          onChange={setPlace}
          mapStyle={mapStyle}
          markerPhotoId={photos[0]?.id ?? null}
        />

        {legs && <TravelLegs initial={legs} mapStyle={mapStyle} />}

        <FormFeedback error={state.error} />

        {/* Saving stays visible while typing. */}
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/90 px-4 pt-3 backdrop-blur-lg">
          <div className="mx-auto flex max-w-2xl gap-3">
            <Link
              href={`/trips/${step.tripId}`}
              className="btn btn-secondary flex-1"
            >
              {t.common.cancel}
            </Link>
            <SubmitButton
              className="btn btn-primary flex-[2]"
              pendingLabel={t.common.saving}
            >
              {t.common.save}
            </SubmitButton>
          </div>
        </div>
      </form>
    </div>
  );
}
