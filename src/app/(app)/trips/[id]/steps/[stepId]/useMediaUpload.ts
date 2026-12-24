"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { fill } from "@/lib/i18n/text";
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, UPLOAD_PART_BYTES } from "@/lib/limits";
import { ConnectionLost, uploadFile } from "@/lib/part-upload";
import type { UploadResult } from "@/lib/view-types";
import { extractPoster } from "@/lib/video-poster";

type Progress = {
  done: number;
  total: number;
  /** Share of the current file sent so far, 0…1. */
  current: number;
  /** Shown instead of the counter, e.g. while a video is prepared. */
  hint?: string;
};

/**
 * The editor's uploads. Files go out one by one: that keeps memory use on
 * the VPS small and shows honest progress along the way. `onUploaded` gets
 * each file's result.
 */
export function useMediaUpload(stepId: number, onUploaded: (result: UploadResult) => void) {
  const { t } = useI18n();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const report = (...lines: string[]) => setProblems((current) => [...current, ...lines]);

  async function upload(files: File[]) {
    if (files.length === 0) return;
    setProblems([]);
    const total = files.length;
    setProgress({ done: 0, total, current: 0 });

    for (const [index, file] of files.entries()) {
      try {
        const isVideo = file.type.startsWith("video/");
        const limit = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
        if (file.size > limit) {
          // Catch it before uploading: otherwise a hundred megabytes travel
          // over the network only for the server to reject them.
          report(
            fill(t.stepEditor.tooLarge, {
              name: file.name,
              size: Math.round(file.size / 1024 / 1024),
              limit: Math.round(limit / 1024 / 1024),
            }),
          );
          continue;
        }

        const fields: Record<string, string | Blob> = {};
        if (isVideo) {
          // The poster frame takes a moment – without a hint this looks like a
          // hang, because the progress bar is still at zero.
          setProgress({ done: index, total, current: 0, hint: t.stepEditor.preparingVideo });
          const { poster, durationMs } = await extractPoster(file);
          fields.poster0 = poster;
          fields.duration0 = String(durationMs);
        }

        const result = await uploadFile<UploadResult>(
          stepId,
          file,
          fields,
          UPLOAD_PART_BYTES,
          (current) => setProgress({ done: index, total, current }),
          (waiting) =>
            setProgress((now) => now && { ...now, hint: waiting ? t.stepEditor.reconnecting : undefined }),
        );
        report(...result.failed.map((f) => `${f.name}: ${f.reason}`));
        onUploaded(result);
      } catch (error) {
        const reason =
          error instanceof ConnectionLost
            ? file.size > UPLOAD_PART_BYTES
              ? t.stepEditor.continueLater
              : t.stepEditor.connectionLost
            : error instanceof Error
              ? error.message
              : t.stepEditor.uploadFailed;
        report(`${file.name}: ${reason}`);
      } finally {
        setProgress({ done: index + 1, total, current: 0 });
      }
    }

    setProgress(null);
  }

  const percent = progress
    ? Math.round(((progress.done + progress.current) / progress.total) * 100)
    : 0;

  return { upload, progress, percent, problems, dismissProblems: () => setProblems([]) };
}
