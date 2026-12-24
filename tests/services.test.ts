import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Trip } from "@/db/schema";
import { db, UPLOAD_DIR } from "@/db";
import { sessions, steps, users } from "@/db/schema";
import { createSession, createUser, getCurrentUser } from "@/lib/auth";
import { ServiceError } from "@/lib/errors";
import { TRIP_SUMMARY_MAX_LENGTH, TRIP_TITLE_MAX_LENGTH } from "@/lib/limits";
import { messageFor } from "@/lib/messages";
import type { TripAccess } from "@/lib/share";
import { cleanupOrphanedCovers, getPhoto } from "@/lib/photos";
import {
  cleanupStaleDrafts,
  createStep,
  getCoverPhoto,
  getStep,
  getSteps,
  getTrip,
  listTrips,
  summarizeSteps,
  updateTrip,
} from "@/lib/trips";
import { authenticate, changePassword, createFirstAccount } from "@/lib/services/accounts";
import { postComment } from "@/lib/services/comments";
import { createApiToken, resolveApiToken } from "@/lib/tokens";
import { latestCursor } from "@/lib/changes";
import { addMediaToStep, type IncomingMedia, sortPhotos, uploadCover } from "@/lib/services/media";
import { createStepFromApp, patchStep, removeStep, saveStep, startStep } from "@/lib/services/steps";
import {
  createTripFor,
  deleteTripConfirmed,
  setCoverPhoto,
  updateSharing,
} from "@/lib/services/trips";
import { redeemViewer } from "@/lib/services/viewers";
import { makeJpeg } from "./helpers/exif";

async function author() {
  return createUser({ email: "a@example.com", name: "A", password: "long enough pw" });
}

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toSatisfy(
    (error) => error instanceof ServiceError && error.code === code,
  );
}

function jpegFile(name: string, data: Buffer, type = "image/jpeg"): IncomingMedia {
  return { name, type, size: data.length, read: async () => data };
}

describe("trips", () => {
  it("validates title and date range", async () => {
    const user = await author();
    await expectCode(createTripFor(user.id, { title: "  " }), "trip_title_required");
    await expectCode(
      createTripFor(user.id, { title: "X", startDate: "2026-07-20", endDate: "2026-07-01" }),
      "trip_dates_reversed",
    );
    await expectCode(
      createTripFor(user.id, { title: "X", startDate: "01.07.2026" }),
      "date_invalid",
    );
    const trip = await createTripFor(user.id, {
      title: " Norway ",
      summary: "",
      startDate: "2026-07-01",
      endDate: "",
    });
    expect(trip).toMatchObject({ title: "Norway", summary: null, endDate: null });
  });

  it("caps title and description", async () => {
    const user = await author();
    await expectCode(
      createTripFor(user.id, { title: "x".repeat(TRIP_TITLE_MAX_LENGTH + 1) }),
      "trip_title_too_long",
    );
    await expectCode(
      createTripFor(user.id, { title: "X", summary: "x".repeat(TRIP_SUMMARY_MAX_LENGTH + 1) }),
      "trip_summary_too_long",
    );
  });

  it("leads with the timeline's first photo in the list and the API alike", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const later = await startStep(trip.id, user.id);
    await saveStep(later.id, { body: "Later", occurredDate: "2026-07-10" });
    const earlier = await startStep(trip.id, user.id);
    await saveStep(earlier.id, { body: "Earlier", occurredDate: "2026-07-01" });
    // Uploaded first, but to the later step.
    await addMediaToStep(later.id, [jpegFile("late.jpg", await makeJpeg(200, 100))]);
    const { photos } = await addMediaToStep(earlier.id, [
      jpegFile("early.jpg", await makeJpeg(200, 100)),
    ]);

    const [summary] = await listTrips({ ids: [trip.id] });
    const stats = summarizeSteps(trip, await getSteps(trip.id));
    expect(summary.coverPhoto?.id).toBe(photos[0].id);
    expect(stats.coverPhotoId).toBe(photos[0].id);
    expect(summary.photoCount).toBe(2);
    expect(stats.photoCount).toBe(2);
  });

  it("moves a trip up the list when photos arrive", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const step = await startStep(trip.id, user.id);
    await saveStep(step.id, { body: "Fjords" });
    await updateTrip(trip.id, {});
    const before = (await getTrip(trip.id))!.updatedAt;
    await new Promise((resolve) => setTimeout(resolve, 5));
    await addMediaToStep(step.id, [jpegFile("a.jpg", await makeJpeg(200, 100))]);
    expect((await getTrip(trip.id))!.updatedAt).toBeGreaterThan(before);
  });

  it("only deletes after the exact title was typed", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    await expect(deleteTripConfirmed(trip.id, "norway")).rejects.toSatisfy(
      (error) =>
        error instanceof ServiceError &&
        messageFor("en", error.code, error.params).includes("“Norway”") &&
        messageFor("de", error.code, error.params).includes("„Norway“"),
    );
    await deleteTripConfirmed(trip.id, " Norway ");
    expect(await getTrip(trip.id)).toBeNull();
  });

  it("refuses another trip's photo as cover", async () => {
    const user = await author();
    const norway = await createTripFor(user.id, { title: "Norway" });
    const iceland = await createTripFor(user.id, { title: "Iceland" });
    const step = await startStep(iceland.id, user.id);
    const { photos } = await addMediaToStep(step.id, [
      jpegFile("a.jpg", await makeJpeg(200, 100)),
    ]);
    await expectCode(setCoverPhoto(norway.id, photos[0].id), "photo_not_found");
    await setCoverPhoto(iceland.id, photos[0].id);
    expect((await getTrip(iceland.id))?.coverPhotoId).toBe(photos[0].id);
  });

  it("sets, keeps and removes the share password", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    await expectCode(
      updateSharing(trip.id, { enabled: true, password: "fjord" }),
      "share_password_too_short",
    );
    await updateSharing(trip.id, { enabled: true, password: "fjordland" });
    const hash = (await getTrip(trip.id))!.sharePasswordHash;
    expect(hash).toBeTruthy();

    // An empty password field keeps the current one.
    await updateSharing(trip.id, { enabled: true, password: "" });
    expect((await getTrip(trip.id))!.sharePasswordHash).toBe(hash);

    await updateSharing(trip.id, { enabled: false, removePassword: true });
    expect(await getTrip(trip.id)).toMatchObject({
      shareEnabled: false,
      sharePasswordHash: null,
    });
  });
});

describe("steps", () => {
  it("refuses to save an empty step", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const step = await startStep(trip.id, user.id);
    await expectCode(saveStep(step.id, { body: "  " }), "step_empty");
  });

  it("changes the date but keeps the time of day", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const step = await startStep(trip.id, user.id);
    const before = new Date(step.occurredAt);

    await saveStep(step.id, { body: "Fjords", occurredDate: "2026-07-04" });
    const after = new Date((await getStep(step.id))!.occurredAt);
    expect([after.getFullYear(), after.getMonth(), after.getDate()]).toEqual([2026, 6, 4]);
    expect(after.getHours()).toBe(before.getHours());
    expect(after.getMinutes()).toBe(before.getMinutes());
  });

  it("forgets the country when a step moves, but not when only its name changes", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Iberia" });
    const step = await createStep({
      tripId: trip.id, userId: user.id, published: true,
      placeName: "Lisbon, Portugal", countryCode: "PT", lat: 38.72, lon: -9.14,
    });
    expect((await patchStep(step.id, { placeName: "Our hotel" })).countryCode).toBe("PT");
    const moved = await patchStep(step.id, { placeName: "Madrid, Spain", lat: 40.42, lon: -3.7 });
    expect(moved.countryCode).toBeNull();
  });

  it("answers a parallel retry from the app with the first step", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const send = () =>
      createStepFromApp(trip.id, user.id, { clientUuid: "same-uuid", body: "Hello", publish: true });
    const [a, b] = await Promise.all([send(), send()]);
    expect(a.step.id).toBe(b.step.id);
    expect([a.created, b.created].sort()).toEqual([false, true]);
    expect(await getSteps(trip.id)).toHaveLength(1);
  });

  it("cleans up empty drafts, but spares text and steps still waiting for the app's photos", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const draft = async (input: { body?: string; clientUuid?: string }, days: number) => {
      const step = await createStep({ tripId: trip.id, userId: user.id, published: false, ...input });
      db.update(steps).set({ updatedAt: Date.now() - days * 86_400_000 }).where(eq(steps.id, step.id)).run();
      return step.id;
    };
    const unused = await draft({}, 8);
    const fresh = await draft({}, 6);
    const written = await draft({ body: "A long day" }, 200);
    const waiting = await draft({ clientUuid: "waiting" }, 60);
    const abandoned = await draft({ clientUuid: "abandoned" }, 91);

    await cleanupStaleDrafts();
    const kept = await Promise.all([unused, fresh, written, waiting, abandoned].map(getStep));
    expect(kept.map(Boolean)).toEqual([false, true, true, true, false]);
  });

  it("saves captions only for the step's own photos", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const step = await startStep(trip.id, user.id);
    const { photos } = await addMediaToStep(step.id, [
      jpegFile("a.jpg", await makeJpeg(200, 100)),
    ]);
    await saveStep(step.id, {
      body: "x",
      captions: { [photos[0].id]: "  Sunset  ", 999999: "foreign" },
    });
    expect((await getStep(step.id))!.photos[0].caption).toBe("Sunset");
  });

  it("sorts a step's photos and leaves other steps alone", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const withPhotos = async (...names: string[]) => {
      const step = await startStep(trip.id, user.id);
      const files = await Promise.all(names.map(async (name) => jpegFile(name, await makeJpeg(200, 100))));
      return { id: step.id, photos: (await addMediaToStep(step.id, files)).photos.map((p) => p.id) };
    };
    const order = async (id: number) => (await getStep(id))!.photos.map((p) => p.id);
    const first = await withPhotos("a.jpg", "b.jpg", "c.jpg");
    const other = await withPhotos("d.jpg", "e.jpg");
    const [a, b, c] = first.photos;

    // `b` was uploaded meanwhile: not named, so it goes to the end.
    await sortPhotos(first.id, [c, other.photos[1], a]);
    expect(await order(first.id)).toEqual([c, a, b]);
    expect(await order(other.id)).toEqual(other.photos);

    // The next upload still comes last.
    const { photos: added } = await addMediaToStep(first.id, [jpegFile("f.jpg", await makeJpeg(200, 100))]);
    expect(await order(first.id)).toEqual([c, a, b, added[0].id]);

    // The web editor saves the order with the step; an unchanged one isn't news.
    await saveStep(first.id, { body: "x", photoIds: [b, a, c, added[0].id] });
    expect(await order(first.id)).toEqual([b, a, c, added[0].id]);
    const cursor = await latestCursor();
    await sortPhotos(first.id, [b, a]);
    expect(await latestCursor()).toBe(cursor);
    await sortPhotos(first.id, [a, b]);
    expect(await latestCursor()).toBe(cursor + 1);
    await expect(sortPhotos(999, [a])).rejects.toThrow("step_not_found");
  });
});

describe("media", () => {
  it("takes place and time from the first photo and publishes the step", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const step = await startStep(trip.id, user.id);

    const result = await addMediaToStep(step.id, [
      jpegFile(
        "bergen.jpg",
        await makeJpeg(200, 100, {
          lat: 60.39,
          lon: 5.32,
          dateTimeOriginal: "2025:07:01 08:00:00",
        }),
      ),
    ]);

    expect(result.failed).toEqual([]);
    expect(result.derived.lat).toBeCloseTo(60.39, 3);
    const saved = (await getStep(step.id))!;
    expect(saved.published).toBe(true);
    expect(saved.occurredAt).toBe(new Date(2025, 6, 1, 8, 0, 0).getTime());
  });

  it("reports oversized, unsupported and poster-less files without aborting", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const step = await startStep(trip.id, user.id);
    const tooBig: IncomingMedia = {
      name: "huge.jpg",
      type: "image/jpeg",
      size: 26 * 1024 * 1024,
      read: async () => {
        throw new Error("must not be read");
      },
    };

    const result = await addMediaToStep(step.id, [
      tooBig,
      jpegFile("doc.pdf", Buffer.from("%PDF"), "application/pdf"),
      { name: "clip.mp4", type: "video/mp4", size: 10, read: async () => Buffer.from("v") },
      jpegFile("ok.jpg", await makeJpeg(200, 100)),
    ]);

    expect(result.failed).toEqual([
      { name: "huge.jpg", code: "image_too_large" },
      { name: "doc.pdf", code: "unsupported_format" },
      { name: "clip.mp4", code: "poster_missing" },
    ]);
    expect(result.photos).toHaveLength(1);
  });

  it("answers a parallel retry with the first photo and leaves no files behind", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const step = await startStep(trip.id, user.id);
    const data = await makeJpeg(200, 100);
    const upload = () =>
      addMediaToStep(step.id, [{ ...jpegFile("a.jpg", data), clientUuid: "same-uuid" }]);

    const before = new Set(fs.readdirSync(UPLOAD_DIR));
    const [first, second] = await Promise.all([upload(), upload()]);
    const added = fs.readdirSync(UPLOAD_DIR).filter((entry) => !before.has(entry));

    expect(first.failed).toEqual([]);
    expect(second.failed).toEqual([]);
    expect(second.photos[0].id).toBe(first.photos[0].id);
    expect(added).toEqual([first.photos[0].storageKey]);
  });
});

describe("covers", () => {
  async function tripWithStepPhoto() {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const step = await startStep(trip.id, user.id);
    const { photos } = await addMediaToStep(step.id, [jpegFile("a.jpg", await makeJpeg(200, 100))]);
    return { trip, stepPhoto: photos[0] };
  }

  const cover = async () => jpegFile("cover.jpg", await makeJpeg(300, 200));

  it("finds the photo behind the cover: the chosen one, otherwise the first", async () => {
    const { trip, stepPhoto } = await tripWithStepPhoto();
    const coverOf = async () =>
      (await getCoverPhoto((await getTrip(trip.id))!, await getSteps(trip.id)))?.id;
    expect(await coverOf()).toBe(stepPhoto.id);
    const uploaded = await uploadCover(trip.id, await cover());
    expect(await coverOf()).toBe(uploaded.id);
    expect(await getCoverPhoto({ coverPhotoId: null }, [])).toBeNull();
  });

  it("removes a replaced uploaded cover, files included", async () => {
    const { trip } = await tripWithStepPhoto();
    const first = await uploadCover(trip.id, await cover());
    const second = await uploadCover(trip.id, await cover());

    expect(await getPhoto(first.id)).toBeNull();
    expect(fs.existsSync(path.join(UPLOAD_DIR, first.storageKey))).toBe(false);
    expect((await getTrip(trip.id))!.coverPhotoId).toBe(second.id);
  });

  it("removes the uploaded cover when a step photo becomes the cover", async () => {
    const { trip, stepPhoto } = await tripWithStepPhoto();
    const uploaded = await uploadCover(trip.id, await cover());
    await setCoverPhoto(trip.id, stepPhoto.id);
    expect(await getPhoto(uploaded.id)).toBeNull();
  });

  it("keeps a step photo that stops being the cover", async () => {
    const { trip, stepPhoto } = await tripWithStepPhoto();
    await setCoverPhoto(trip.id, stepPhoto.id);
    await uploadCover(trip.id, await cover());
    expect(await getPhoto(stepPhoto.id)).not.toBeNull();
  });

  it("falls back to another photo when the cover's step is deleted", async () => {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const [first, second] = [await startStep(trip.id, user.id), await startStep(trip.id, user.id)];
    const image = jpegFile("a.jpg", await makeJpeg(200, 100));
    const cover = (await addMediaToStep(first.id, [image])).photos[0];
    const left = (await addMediaToStep(second.id, [image])).photos[0];
    await setCoverPhoto(trip.id, cover.id);

    await removeStep(first.id);
    expect((await getTrip(trip.id))!.coverPhotoId).toBeNull();
    expect((await listTrips())[0].coverPhoto?.id).toBe(left.id);

    // Trips that already lost their cover this way are repaired at startup.
    await updateTrip(trip.id, { coverPhotoId: cover.id });
    await cleanupOrphanedCovers();
    expect((await getTrip(trip.id))!.coverPhotoId).toBeNull();
  });

  it("cleans up covers orphaned before replacing removed them", async () => {
    const { trip } = await tripWithStepPhoto();
    const orphan = await uploadCover(trip.id, await cover());
    // How older versions left it: the trip points elsewhere, the row stays.
    await updateTrip(trip.id, { coverPhotoId: null });
    const current = await uploadCover(trip.id, await cover());

    await cleanupOrphanedCovers();

    expect(await getPhoto(orphan.id)).toBeNull();
    expect(await getPhoto(current.id)).not.toBeNull();
  });
});

describe("comments", () => {
  async function commentable(access: TripAccess["kind"]) {
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    const step = await startStep(trip.id, user.id);
    await saveStep(step.id, { body: "Fjords" });
    const resolveAccess = async (_trip: Trip) => ({ kind: access }) as TripAccess;
    return { trip, step, resolveAccess };
  }

  it("refuses drafts – they aren't in the timeline", async () => {
    const { trip, resolveAccess } = await commentable("guest");
    const draft = await startStep(trip.id, trip.createdBy!);
    await expectCode(
      postComment({
        tripId: trip.id,
        stepId: draft.id,
        raw: { authorName: "Eve", body: "Hi" },
        clientKey: "eve",
        resolveAccess,
      }),
      "step_not_found",
    );
  });

  it("lets guests comment and trims the input", async () => {
    const { trip, step, resolveAccess } = await commentable("guest");
    const { comment } = await postComment({
      tripId: trip.id,
      stepId: step.id,
      raw: { authorName: "  Grandma ", body: " Beautiful! " },
      clientKey: "guest-1",
      resolveAccess,
    });
    expect(comment).toMatchObject({ authorName: "Grandma", body: "Beautiful!" });
  });

  it("refuses visitors without access", async () => {
    const { trip, step, resolveAccess } = await commentable("locked");
    await expectCode(
      postComment({
        tripId: trip.id,
        stepId: step.id,
        raw: { authorName: "Eve", body: "Hi" },
        clientKey: "eve",
        resolveAccess,
      }),
      "trip_not_shared",
    );
  });

  it("refuses steps of other trips", async () => {
    const { trip, step, resolveAccess } = await commentable("guest");
    const other = await createTripFor(trip.createdBy!, { title: "Iceland" });
    const foreignStep = await startStep(other.id, trip.createdBy!);
    expect(foreignStep.id).not.toBe(step.id);
    await expectCode(
      postComment({
        tripId: trip.id,
        stepId: foreignStep.id,
        raw: { authorName: "Eve", body: "Hi" },
        clientKey: "eve",
        resolveAccess,
      }),
      "step_not_found",
    );
  });

  it("brakes after five comments per minute and sender", async () => {
    const { trip, step, resolveAccess } = await commentable("guest");
    const send = () =>
      postComment({
        tripId: trip.id,
        stepId: step.id,
        raw: { authorName: "Spammer", body: "again" },
        clientKey: "spammer",
        resolveAccess,
      });
    for (let i = 0; i < 5; i++) await send();
    await expectCode(send(), "comment_rate_limited");
  });
});

describe("brakes", () => {
  it("locks an account after repeated failures, from any address", async () => {
    await author();
    for (let i = 0; i < 10; i++) {
      // A new address every time, as with a faked X-Forwarded-For.
      await expectCode(authenticate({ email: "a@example.com", password: "nope" }, `ip-${i}`), "credentials_invalid");
    }
    await expectCode(
      authenticate({ email: "a@example.com", password: "long enough pw" }, "ip-new"),
      "too_many_attempts",
    );
    // Other accounts aren't affected.
    await createUser({ email: "b@example.com", name: "B", password: "long enough pw" });
    expect((await authenticate({ email: "b@example.com", password: "long enough pw" }, "ip-new")).email).toBe(
      "b@example.com",
    );
  }, 30_000); // 11 bcrypt comparisons plus two hashes – over 5 s on a busy runner

  it("holds against guesses sent all at once", async () => {
    await author();
    const guesses = await Promise.allSettled(
      Array.from({ length: 14 }, (_, i) =>
        authenticate({ email: "a@example.com", password: `guess-${i}` }, `ip-${i}`),
      ),
    );
    const codes = guesses.map((guess) => (guess.status === "rejected" ? guess.reason.code : "let in"));
    expect(codes.filter((code) => code === "credentials_invalid")).toHaveLength(10);
    expect(codes.filter((code) => code === "too_many_attempts")).toHaveLength(4);
  }, 30_000); // 10 bcrypt comparisons, 14 without the limit

  it("doesn't count right passwords as failures", async () => {
    await author();
    for (let i = 0; i < 12; i++) {
      await authenticate({ email: "a@example.com", password: "long enough pw" }, `ip-${i}`);
    }
  }, 30_000); // 12 bcrypt comparisons

  it("brakes guessing a share password per trip", async () => {
    const { unlockShare } = await import("@/lib/services/share");
    const user = await author();
    const trip = await createTripFor(user.id, { title: "Norway" });
    await updateSharing(trip.id, { enabled: true, password: "fjordland" });
    const token = (await getTrip(trip.id))!.shareToken;

    for (let i = 0; i < 20; i++) {
      await expectCode(unlockShare(token, `guess-${i}`, `ip-${i}`), "share_password_wrong");
    }
    await expectCode(unlockShare(token, "fjordland", "ip-new"), "too_many_attempts");
  }, 30_000); // 20 bcrypt comparisons

  it("brakes one address however many accounts it tries", async () => {
    for (let i = 0; i < 10; i++) {
      await expectCode(authenticate({ email: `u${i}@example.com`, password: "nope" }, "one-ip"), "credentials_invalid");
    }
    await expectCode(authenticate({ email: "z@example.com", password: "nope" }, "one-ip"), "too_many_attempts");
  });
});

describe("accounts", () => {
  it("opens setup only while no account exists", async () => {
    await createFirstAccount({ email: "first@example.com", password: "long enough pw" });
    await expectCode(
      createFirstAccount({ email: "second@example.com", password: "long enough pw" }),
      "account_exists",
    );
  });

  it("lets only one of two simultaneous setup forms through", async () => {
    const results = await Promise.allSettled([
      createFirstAccount({ email: "first@example.com", password: "long enough pw" }),
      createFirstAccount({ email: "second@example.com", password: "long enough pw" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect((rejected as PromiseRejectedResult).reason).toMatchObject({ code: "account_exists" });
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it("gives no hint which part of the credentials was wrong", async () => {
    await author();
    await expectCode(authenticate({ email: "a@example.com", password: "nope" }, "client"), "credentials_invalid");
    await expectCode(authenticate({ email: "x@example.com", password: "nope" }, "client"), "credentials_invalid");
    await expectCode(authenticate({ email: "", password: "" }, "client"), "credentials_missing");
    expect((await authenticate({ email: "A@example.com", password: "long enough pw" }, "client")).email).toBe(
      "a@example.com",
    );
  });

  it("requires the current password to change it", async () => {
    const user = await author();
    await expectCode(
      changePassword(user, { currentPassword: "wrong", newPassword: "another long pw" }, "client"),
      "current_password_wrong",
    );
    await changePassword(
      user,
      { currentPassword: "long enough pw", newPassword: "another long pw" },
      "client",
    );
    await authenticate({ email: "a@example.com", password: "another long pw" }, "client");
  });

  it("brakes guessing the current password like a login", async () => {
    const user = await author();
    for (let attempt = 0; attempt < 10; attempt++) {
      await expectCode(
        changePassword(
          user,
          { currentPassword: "wrong", newPassword: "another long pw" },
          `client-${attempt}`,
        ),
        "current_password_wrong",
      );
    }
    // Even the right password from a fresh address waits now – and so does the login.
    await expectCode(
      changePassword(user, { currentPassword: "long enough pw", newPassword: "another long pw" }, "fresh"),
      "too_many_attempts",
    );
    await expectCode(
      authenticate({ email: "a@example.com", password: "long enough pw" }, "fresh"),
      "too_many_attempts",
    );
  });

  it("ends every other web session and every app device when the password changes", async () => {
    const user = await author();
    await createSession(user.id); // another browser
    await createSession(user.id); // this one – its cookie is in the jar now
    const { token } = await createApiToken(user.id, "iPhone");

    await changePassword(
      user,
      { currentPassword: "long enough pw", newPassword: "another long pw" },
      "client",
    );

    expect(await db.select().from(sessions)).toHaveLength(1);
    expect((await getCurrentUser())?.id).toBe(user.id);
    expect(await resolveApiToken(token)).toBeNull();
  });
});

describe("invitations", () => {
  it("refuses a mangled share link instead of failing on it", async () => {
    for (const shareLink of ["https://trips.example.com/s/%E0%A4%A", "%E0%A4%A", "https://trips.example.com/s/unknown"]) {
      await expectCode(redeemViewer({ shareLink, name: "Bob" }, "client"), "share_link_invalid");
    }
  });
});

describe("trip list", () => {
  it("counts published steps and step photos, and falls back to the first photo as cover", async () => {
    const user = await author();
    const norway = await createTripFor(user.id, { title: "Norway" });
    const empty = await createTripFor(user.id, { title: "Empty" });
    const step = await startStep(norway.id, user.id);
    await startStep(norway.id, user.id); // a draft – doesn't count
    const { photos } = await addMediaToStep(step.id, [
      jpegFile("a.jpg", await makeJpeg(200, 100)),
      jpegFile("b.jpg", await makeJpeg(200, 100)),
    ]);

    const [summary] = await listTrips({ ids: [norway.id] });
    expect(summary).toMatchObject({ stepCount: 1, photoCount: 2 });
    expect(summary.coverPhoto?.id).toBe(photos[0].id);

    // The uploaded cover wins, but isn't a trip photo.
    const cover = await uploadCover(norway.id, jpegFile("c.jpg", await makeJpeg(300, 200)));
    const [withCover] = await listTrips({ ids: [norway.id] });
    expect(withCover).toMatchObject({ photoCount: 2 });
    expect(withCover.coverPhoto?.id).toBe(cover.id);

    const all = await listTrips();
    expect(all.map((t) => t.id).sort()).toEqual([norway.id, empty.id].sort());
    expect(all.find((t) => t.id === empty.id)).toMatchObject({
      stepCount: 0,
      photoCount: 0,
      coverPhoto: null,
    });
    expect(await listTrips({ ids: [] })).toEqual([]);
  });
});
