import "server-only";

import crypto from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DATA_DIR } from "@/db";
import { ServiceError } from "./errors";
import { MAX_VIDEO_BYTES, UPLOAD_PART_BYTES } from "./limits";
import { TMP_DIR, type MultipartForm, type UploadedFile } from "./multipart";
import { getPhotoByClientUuid } from "./photos";

/**
 * Large files sent in parts ([E25]): each part is a request of its own and
 * stays here until the file is complete, so an upload that broke off goes on
 * where it stopped. Not in `tmp/` – that's emptied at every start, and these
 * must survive one.
 */
const PARTS_DIR = path.join(DATA_DIR, "partial");
const KEPT_FOR_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PARTS = Math.ceil(MAX_VIDEO_BYTES / UPLOAD_PART_BYTES);

/** Per account, so nobody continues or reads somebody else's upload. */
function directoryFor(userId: number, uploadId: string) {
  // Becomes part of a path.
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uploadId)) throw new ServiceError("invalid_request");
  return path.join(PARTS_DIR, `${userId}-${uploadId.toLowerCase()}`);
}

async function storedParts(directory: string) {
  const names = await fs.readdir(directory).catch(() => [] as string[]);
  return names.filter((name) => /^\d+$/.test(name)).map(Number).sort((a, b) => a - b);
}

export async function uploadStatus(userId: number, uploadId: string) {
  const directory = directoryFor(userId, uploadId);
  return {
    partBytes: UPLOAD_PART_BYTES,
    parts: await storedParts(directory),
    /** The photo exists already; only the answer got lost. */
    done: (await getPhotoByClientUuid(uploadId)) !== null,
  };
}

/** Stores one part. Sent again, it replaces the first. */
export async function savePart(userId: number, uploadId: string, part: number, request: Request) {
  const directory = directoryFor(userId, uploadId);
  if (!Number.isInteger(part) || part < 0 || part >= MAX_PARTS || !request.body) {
    throw new ServiceError("invalid_request");
  }
  await fs.mkdir(directory, { recursive: true });
  // Under another name until it's whole.
  const unfinished = path.join(directory, `${crypto.randomUUID()}.part`);
  let size = 0;
  try {
    await pipeline(
      Readable.fromWeb(request.body as never),
      async function* (chunks: AsyncIterable<Buffer>) {
        for await (const chunk of chunks) {
          size += chunk.length;
          if (size > UPLOAD_PART_BYTES) throw new ServiceError("invalid_request");
          yield chunk;
        }
      },
      createWriteStream(unfinished),
    );
    await fs.rename(unfinished, path.join(directory, String(part)));
  } catch (error) {
    await fs.rm(unfinished, { force: true });
    // Aborted on the way, or too large. A full disk is the server's trouble.
    if ((error as NodeJS.ErrnoException).code === "ENOSPC") throw error;
    throw new ServiceError("invalid_request");
  }
}

/**
 * Puts the parts together and hands the file to `fn`, like `withMultipart`.
 * Without all parts – or with ones of another size, from a client that cut
 * the file differently – it's `upload_incomplete`: the client asks for the
 * status and sends what's missing.
 */
async function withAssembled<T>(
  userId: number,
  uploadId: string,
  file: { field: string; name: string; type: string; size: number },
  fn: (file: UploadedFile) => Promise<T>,
): Promise<T> {
  const directory = directoryFor(userId, uploadId);
  const { size } = file;
  if (!Number.isInteger(size) || size <= 0 || size > MAX_VIDEO_BYTES) throw new ServiceError("video_too_large");

  // Sent again after a lost answer: `addMediaToStep` returns the photo there
  // is and never looks at the file.
  const target = path.join(TMP_DIR, crypto.randomUUID());
  if (await getPhotoByClientUuid(uploadId)) return fn({ ...file, path: target });

  const count = Math.ceil(size / UPLOAD_PART_BYTES);
  let complete = true;
  for (let part = 0; part < count; part++) {
    const expected = part < count - 1 ? UPLOAD_PART_BYTES : size - part * UPLOAD_PART_BYTES;
    const stored = await fs.stat(path.join(directory, String(part))).catch(() => null);
    if (stored?.size === expected) continue;
    complete = false;
    if (stored) await fs.rm(path.join(directory, String(part)), { force: true });
  }
  if (!complete) throw new ServiceError("upload_incomplete");

  await fs.mkdir(TMP_DIR, { recursive: true });
  // Out of the way first: a second request for the same upload finds nothing.
  const taken = `${target}.parts`;
  await fs.rename(directory, taken).catch(() => {
    throw new ServiceError("upload_incomplete");
  });
  try {
    // Onto the first part, and each one deleted once it's copied: a video
    // never takes up its size twice.
    await fs.rename(path.join(taken, "0"), target);
    for (let part = 1; part < count; part++) {
      const source = path.join(taken, String(part));
      await pipeline(createReadStream(source), createWriteStream(target, { flags: "a" }));
      await fs.rm(source);
    }
    return await fn({ ...file, path: target });
  } finally {
    await fs.rm(taken, { recursive: true, force: true });
    await fs.rm(target, { force: true });
  }
}

/** The form's file, or the one sent in parts before that its `uploadId` names. */
export function withFormFile<T>(
  form: MultipartForm,
  field: string,
  userId: number,
  fn: (file: UploadedFile | null) => Promise<T>,
): Promise<T> {
  const { fields } = form;
  const uploadId = fields.get("uploadId");
  if (!uploadId) return fn(form.file(field));
  return withAssembled(
    userId,
    uploadId,
    {
      field,
      name: fields.get("fileName") || "upload",
      type: fields.get("mimeType") ?? "",
      size: Number(fields.get("size")),
    },
    fn,
  );
}

/** Unfinished uploads nobody went on with; runs at startup and daily. */
export async function cleanupPartialUploads() {
  const names = await fs.readdir(PARTS_DIR).catch(() => [] as string[]);
  for (const name of names) {
    const directory = path.join(PARTS_DIR, name);
    // Every new part touches the folder.
    const stat = await fs.stat(directory).catch(() => null);
    if (stat && stat.mtimeMs < Date.now() - KEPT_FOR_MS) await fs.rm(directory, { recursive: true, force: true });
  }
}
