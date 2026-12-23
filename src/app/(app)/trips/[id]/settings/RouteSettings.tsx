"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import ListRow, { RowAction } from "@/components/ListRow";
import { useI18n } from "@/lib/i18n/client";
import { fill } from "@/lib/i18n/text";
import { MAX_TRACK_BYTES, MAX_TRACKS } from "@/lib/limits";
import { removeTrackAction, setShowRouteAction } from "../../../actions";

/** The real way on the map ([E22]): the switch and the imported GPX files. */
export default function RouteSettings({
  tripId,
  showRoute,
  routing,
  tracks,
}: {
  tripId: number;
  showRoute: boolean;
  /** Whether the server asks the routing service for roads. */
  routing: boolean;
  tracks: { id: number; name: string; date: string | null }[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [enabled, setEnabled] = useState(showRoute);
  const [switching, startSwitching] = useTransition();
  const [trimEnds, setTrimEnds] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  function toggle() {
    const next = !enabled;
    setEnabled(next);
    startSwitching(async () => {
      const { error } = await setShowRouteAction(tripId, next);
      if (!error) return;
      setEnabled(!next);
      setProblems([error]);
    });
  }

  /** One file per request, so a broken one doesn't stop the others. */
  async function upload(files: File[]) {
    setProblems([]);
    setUploading(true);
    for (const file of files) {
      let problem: string | null = null;
      if (file.size > MAX_TRACK_BYTES) problem = fill(t.errors.track_too_large);
      else {
        const body = new FormData();
        // Before the file: the server reads the form as it comes in.
        body.set("trimEnds", String(trimEnds));
        body.set("file", file);
        try {
          const response = await fetch(`/api/trips/${tripId}/tracks`, { method: "POST", body });
          if (!response.ok) {
            const answer = (await response.json().catch(() => null)) as { error?: string } | null;
            problem = answer?.error ?? `HTTP ${response.status}`;
          }
        } catch {
          problem = t.stepEditor.connectionLost;
        }
      }
      if (problem) setProblems((current) => [...current, `${file.name}: ${problem}`]);
    }
    setUploading(false);
    if (fileInput.current) fileInput.current.value = "";
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={enabled}
          disabled={switching}
          onChange={toggle}
          className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent)]"
        />
        <span>
          <span className="block font-medium">{t.routeSettings.toggle}</span>
          <span className="block text-[14px] text-ink-soft">{t.routeSettings.toggleHint}</span>
        </span>
      </label>

      {enabled && (
        <>
          <div>
            <h3 className="font-medium">{t.routeSettings.tracksHeading}</h3>
            <p className="mt-1 text-[14px] text-ink-soft">{t.routeSettings.tracksText}</p>

            {tracks.length > 0 && (
              <ul className="mt-3 space-y-2">
                {tracks.map((track) => (
                  <ListRow key={track.id} title={track.name} detail={track.date ?? t.routeSettings.noDate}>
                    <RowAction action={removeTrackAction} name="trackId" value={track.id}>
                      {t.common.remove}
                    </RowAction>
                  </ListRow>
                ))}
              </ul>
            )}

            <label className="mt-3 flex items-start gap-2 text-sm text-ink-soft">
              <input
                type="checkbox"
                checked={trimEnds}
                onChange={(event) => setTrimEnds(event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
              />
              {t.routeSettings.trimEnds}
            </label>

            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={uploading || tracks.length >= MAX_TRACKS}
              className="btn btn-secondary mt-3 px-4 py-2.5 text-sm"
            >
              {uploading ? t.routeSettings.importing : t.routeSettings.import}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".gpx,application/gpx+xml"
              multiple
              className="hidden"
              onChange={(event) => void upload([...(event.target.files ?? [])])}
            />
          </div>

          <div>
            <h3 className="font-medium">{t.routeSettings.modesHeading}</h3>
            <p className="mt-1 text-[14px] text-ink-soft">
              {t.routeSettings.modesText}{" "}
              {routing ? t.routeSettings.routingOn : t.routeSettings.routingOff}
            </p>
          </div>
        </>
      )}

      {problems.length > 0 && (
        <ul role="alert" className="space-y-1 rounded-2xl bg-accent-soft px-4 py-3 text-[13px] text-accent">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
