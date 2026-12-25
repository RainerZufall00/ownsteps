import "server-only";

import { and, asc, eq, isNotNull, isNull, notExists } from "drizzle-orm";
import { db } from "@/db";
import { photos, trips, type Photo } from "@/db/schema";
import { recordChange } from "./changes";
import { deletePhotoFiles, type ExtractedMeta } from "./images";

export async function getPhoto(photoId: number) {
  return (await db.select().from(photos).where(eq(photos.id, photoId)).get()) ?? null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function photosInOrder(tx: Tx, stepId: number) {
  return tx
    .select({ id: photos.id, sortOrder: photos.sortOrder, batch: photos.batch, batchIndex: photos.batchIndex })
    .from(photos)
    .where(eq(photos.stepId, stepId))
    .orderBy(asc(photos.sortOrder), asc(photos.id))
    .all();
}

function renumber(tx: Tx, ordered: { id: number }[]) {
  ordered.forEach((photo, index) => {
    tx.update(photos).set({ sortOrder: index }).where(eq(photos.id, photo.id)).run();
  });
}

/**
 * Stores the row for files `processUpload`/`processVideo` already put on
 * disk. If the insert fails, the files go too – without a row nothing would
 * ever find or delete them.
 *
 * In a step it goes to the end, or before the photos of its `batch` that come
 * after it ([E24]).
 */
export async function createPhoto(
  meta: ExtractedMeta,
  values: Omit<
    typeof photos.$inferInsert,
    "storageKey" | "width" | "height" | "bytes" | "placeholder" | "sortOrder"
  >,
): Promise<Photo> {
  let photo: Photo;
  try {
    photo = db.transaction((tx) => {
      const siblings = values.stepId ? photosInOrder(tx, values.stepId) : [];
      const added = tx
        .insert(photos)
        .values({
          storageKey: meta.storageKey,
          width: meta.width,
          height: meta.height,
          bytes: meta.bytes,
          placeholder: meta.placeholder,
          // Read here and not before processing: several uploads run at once.
          sortOrder: (siblings.at(-1)?.sortOrder ?? -1) + 1,
          ...values,
        })
        .returning()
        .get();
      const { batch, batchIndex } = added;
      const next = siblings.findIndex(
        (photo) => batch !== null && photo.batch === batch && (photo.batchIndex ?? 0) > (batchIndex ?? 0),
      );
      if (next >= 0) renumber(tx, siblings.toSpliced(next, 0, added));
      return added;
    });
  } catch (error) {
    await deletePhotoFiles(meta.storageKey);
    throw error;
  }
  await recordChange(photo.tripId, "photo", photo.id, "upsert");
  return photo;
}

/** Returns the deleted photo, or null if there was none. */
export async function deletePhoto(photoId: number) {
  const photo = await getPhoto(photoId);
  if (!photo) return null;

  await db.delete(photos).where(eq(photos.id, photoId));
  await recordChange(photo.tripId, "photo", photo.id, "delete");
  // The trip's cover must not point at a deleted photo.
  await db
    .update(trips)
    .set({ coverPhotoId: null })
    .where(eq(trips.coverPhotoId, photoId));
  await deletePhotoFiles(photo.storageKey);
  return photo;
}

export async function setPhotoCaption(photoId: number, caption: string | null) {
  const [photo] = await db
    .update(photos)
    .set({ caption })
    .where(eq(photos.id, photoId))
    .returning({ tripId: photos.tripId });
  if (photo) await recordChange(photo.tripId, "photo", photoId, "upsert");
}

/**
 * Puts a step's photos into the given order ([E24]). Photos the list doesn't
 * name – uploaded in the meantime – follow at the end, foreign IDs are ignored.
 */
export async function setPhotoOrder(step: { id: number; tripId: number }, photoIds: number[]) {
  const rank = new Map(photoIds.map((id, index) => [id, index]));
  const changed = db.transaction((tx) => {
    const current = photosInOrder(tx, step.id);
    const wanted = current.toSorted(
      (a, b) => (rank.get(a.id) ?? photoIds.length) - (rank.get(b.id) ?? photoIds.length),
    );
    if (wanted.every((photo, index) => photo.id === current[index].id)) return false;
    renumber(tx, wanted);
    return true;
  });
  // One entry for the step: the apps fetch the whole trip for it anyway.
  if (changed) await recordChange(step.tripId, "step", step.id, "upsert");
}

export async function getPhotoByClientUuid(clientUuid: string) {
  return (await db.select().from(photos).where(eq(photos.clientUuid, clientUuid)).get()) ?? null;
}

/** Removes the files of several photos, e.g. when a step is deleted. */
export async function deletePhotoFilesFor(photoRows: { storageKey: string }[]) {
  await Promise.all(photoRows.map((p) => deletePhotoFiles(p.storageKey)));
}

/**
 * Separately uploaded covers that no trip points at any more – replaced
 * before replacing removed the old one – and trips whose cover is gone,
 * from when deleting a step left it set. Runs at startup.
 */
export async function cleanupOrphanedCovers() {
  await db
    .update(trips)
    .set({ coverPhotoId: null })
    .where(
      and(
        isNotNull(trips.coverPhotoId),
        notExists(db.select({ id: photos.id }).from(photos).where(eq(photos.id, trips.coverPhotoId))),
      ),
    );
  const orphans = await db
    .select({ id: photos.id })
    .from(photos)
    .where(
      and(
        isNull(photos.stepId),
        notExists(
          db.select({ id: trips.id }).from(trips).where(eq(trips.coverPhotoId, photos.id)),
        ),
      ),
    );
  for (const orphan of orphans) await deletePhoto(orphan.id);
}
