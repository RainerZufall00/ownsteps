"use client";

import { useState } from "react";
import { PinIcon, PlusIcon } from "@/components/icons";
import { useI18n } from "@/lib/i18n/client";
import { MAX_LEGS } from "@/lib/limits";
import type { MapStyleConfig } from "@/lib/map";
import { TRAVEL_MODES, type TravelLeg, type TravelMode } from "@/lib/route-geometry";
import PlaceField, { type Place } from "./PlaceField";

/** Like `TravelLeg`, but the place to change may still be missing. */
type Leg = { mode?: TravelMode; to?: Place };

/**
 * How the travellers got to this step ([E22]): one means of travel, or
 * several with the places where they changed. Goes into the form as JSON.
 */
export default function TravelLegs({ initial, mapStyle }: { initial: TravelLeg[]; mapStyle: MapStyleConfig }) {
  const { t } = useI18n();
  const [legs, setLegs] = useState<Leg[]>(initial.length > 0 ? initial : [{}]);
  /** The change whose place is being chosen. */
  const [open, setOpen] = useState<number | null>(null);

  const update = (index: number, change: (leg: Leg) => Leg) =>
    setLegs((current) => current.map((leg, i) => (i === index ? change(leg) : leg)));

  function addStop() {
    setLegs([...legs.slice(0, -1), { ...legs.at(-1), to: { name: "", lat: null, lon: null } }, {}]);
    setOpen(legs.length - 1);
  }

  /** The leg before it runs on to the next change; the one after it goes. */
  function removeStop(index: number) {
    setLegs(legs.flatMap((leg, i) => (i === index ? [{ ...leg, to: legs[i + 1].to }] : i === index + 1 ? [] : [leg])));
    setOpen(null);
  }

  // Without its position a change is left out: the server then asks for it.
  const value = legs.map(({ mode, to }) => ({ mode, to: to && to.lat !== null ? to : undefined }));

  return (
    <div>
      <input type="hidden" name="legs" value={JSON.stringify(value)} />
      <label className="label" htmlFor="travelMode0">
        {t.stepEditor.travelMode}
      </label>
      <ol className="space-y-2">
        {legs.map(({ mode, to }, index) => (
          <li key={index} className="space-y-2">
            <select
              id={`travelMode${index}`}
              aria-label={index > 0 ? t.stepEditor.travelModeNext : undefined}
              value={mode ?? ""}
              onChange={(event) => {
                const chosen = (event.target.value || undefined) as TravelMode | undefined;
                update(index, (leg) => ({ ...leg, mode: chosen }));
              }}
              className="field"
            >
              <option value="">{t.stepEditor.travelModeNone}</option>
              {TRAVEL_MODES.map((option) => (
                <option key={option} value={option}>
                  {t.travelModes[option]}
                </option>
              ))}
            </select>

            {to && open !== index && (
              <div className="flex items-center gap-2 pl-1 text-[15px]">
                <PinIcon className="h-4 w-4 shrink-0 text-accent" />
                <button type="button" onClick={() => setOpen(index)} className="min-w-0 flex-1 truncate text-left">
                  <span className="text-ink-faint">{t.stepEditor.stop} </span>
                  {to.name || (to.lat === null ? t.stepEditor.stopUnset : `${to.lat.toFixed(4)}, ${to.lon?.toFixed(4)}`)}
                </button>
                <button
                  type="button"
                  onClick={() => removeStop(index)}
                  className="text-sm font-medium text-ink-faint transition hover:text-accent"
                >
                  {t.stepEditor.removeStop}
                </button>
              </div>
            )}

            {to && open === index && (
              <div className="space-y-3 rounded-2xl border border-line p-3">
                <PlaceField
                  id={`stop${index}`}
                  label={t.stepEditor.stop}
                  placeholder={t.stepEditor.stopPlaceholder}
                  place={to}
                  onChange={(next) =>
                    update(index, (leg) => ({ ...leg, to: typeof next === "function" ? next(leg.to ?? to) : next }))
                  }
                  mapStyle={mapStyle}
                  markerPhotoId={null}
                />
                <div className="flex gap-2">
                  <button type="button" onClick={() => setOpen(null)} className="btn btn-secondary px-4 py-2 text-sm">
                    {t.stepEditor.stopDone}
                  </button>
                  <button type="button" onClick={() => removeStop(index)} className="btn btn-ghost px-3 py-2 text-sm">
                    {t.stepEditor.removeStop}
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
      {legs.length < MAX_LEGS && (
        <button type="button" onClick={addStop} className="btn btn-ghost mt-2 px-3 py-2 text-sm">
          <PlusIcon className="h-4 w-4" strokeWidth={2} />
          {t.stepEditor.addStop}
        </button>
      )}
      <p className="mt-1.5 text-sm text-ink-faint">{t.stepEditor.travelModeHint}</p>
    </div>
  );
}
