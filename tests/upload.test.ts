import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/upload/route";
import { createSession, createUser } from "@/lib/auth";
import { startStep } from "@/lib/services/steps";
import { createTripFor } from "@/lib/services/trips";
import type { UploadResult } from "@/lib/view-types";
import { makeJpeg } from "./helpers/exif";

async function upload(stepId: number, image: Buffer) {
  const form = new FormData();
  form.append("stepId", String(stepId));
  form.append("files", new File([new Uint8Array(image)], "photo.jpg", { type: "image/jpeg" }));
  const response = await POST(new Request("http://localhost/api/upload", { method: "POST", body: form }));
  return (await response.json()) as UploadResult;
}

describe("uploads from the editor", () => {
  it("hand back the capture date for the date field, or saving would reset it to today", async () => {
    const user = await createUser({ email: "a@example.com", name: "A", password: "long enough pw" });
    await createSession(user.id);
    const trip = await createTripFor(user.id, { title: "Norway" });
    const step = await startStep(trip.id, user.id);

    const dated = await makeJpeg(200, 100, { dateTimeOriginal: "2026:07:01 22:30:00" });
    expect((await upload(step.id, dated)).derived.occurredDate).toBe("2026-07-01");
    // The step has its date now; another photo doesn't move it.
    expect((await upload(step.id, dated)).derived.occurredDate).toBeNull();
  });
});
