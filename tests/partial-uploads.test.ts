import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as upload } from "@/app/api/upload/route";
import { GET as status } from "@/app/api/uploads/[id]/route";
import { PUT as putPart } from "@/app/api/uploads/[id]/[part]/route";
import { POST as postMedia } from "@/app/api/v1/steps/[id]/media/route";
import { GET as apiStatus } from "@/app/api/v1/uploads/[id]/route";
import { PUT as putApiPart } from "@/app/api/v1/uploads/[id]/[part]/route";
import { DATA_DIR, UPLOAD_DIR } from "@/db";
import { createSession, createUser } from "@/lib/auth";
import { MAX_VIDEO_BYTES, UPLOAD_PART_BYTES } from "@/lib/limits";
import { TMP_DIR } from "@/lib/multipart";
import { cleanupPartialUploads } from "@/lib/partial-uploads";
import { createApiToken } from "@/lib/tokens";
import { startStep } from "@/lib/services/steps";
import { createTripFor } from "@/lib/services/trips";
import { makeJpeg } from "./helpers/exif";

const PARTS_DIR = path.join(DATA_DIR, "partial");
const video = crypto.randomBytes(UPLOAD_PART_BYTES * 2 + 1000);
const files = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

let stepId: number;
let userId: number;
beforeEach(async () => {
  const user = await createUser({ email: "a@example.com", name: "A", password: "long enough pw" });
  await createSession(user.id);
  userId = user.id;
  stepId = (await startStep((await createTripFor(user.id, { title: "Norway" })).id, user.id)).id;
});

const get = async (id: string) =>
  (await status(new Request("http://localhost/"), { params: Promise.resolve({ id }) })).json();
const cut = (part: number) => video.subarray(part * UPLOAD_PART_BYTES, (part + 1) * UPLOAD_PART_BYTES);
const put = (id: string, part: number | string, body: BodyInit | Buffer) =>
  putPart(new Request("http://localhost/", { method: "PUT", body: body as BodyInit, duplex: "half" } as RequestInit), {
    params: Promise.resolve({ id, part: String(part) }),
  });
async function finish(id: string, size = video.length) {
  const form = new FormData();
  for (const [name, value] of Object.entries({ stepId, uploadId: id, fileName: "a.mp4", mimeType: "video/mp4", size, duration0: 5000 })) {
    form.set(name, String(value));
  }
  form.set("poster0", new File([new Uint8Array(await makeJpeg(200, 100))], "p.jpg", { type: "image/jpeg" }));
  const response = await upload(new Request("http://localhost/api/upload", { method: "POST", body: form }));
  return { status: response.status, json: await response.json() };
}

describe("uploads in parts", () => {
  it("go on where they stopped and give the same file", async () => {
    const id = crypto.randomUUID();
    expect(await get(id)).toEqual({ partBytes: UPLOAD_PART_BYTES, parts: [], done: false });
    // In any order; the middle one breaks off.
    expect((await put(id, 2, cut(2))).status).toBe(204);
    expect((await put(id, 0, cut(0))).status).toBe(204);
    const broken = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(cut(1).subarray(0, 5000)));
        controller.error(new Error("gone"));
      },
    });
    expect((await put(id, 1, broken)).status).toBe(400);
    expect((await get(id)).parts).toEqual([0, 2]);
    expect((await finish(id)).status).toBe(409);

    expect((await put(id, 1, cut(1))).status).toBe(204);
    const { status: created, json } = await finish(id);
    expect(created).toBe(200);
    expect(json.failed).toEqual([]);
    const stored = fs.readdirSync(UPLOAD_DIR, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name));
    expect(stored.some((file) => fs.statSync(file).size === video.length && fs.readFileSync(file).equals(video))).toBe(true);
    expect(files(PARTS_DIR)).toEqual([]);
    expect(files(TMP_DIR)).toEqual([]);

    // The answer got lost: asking again gives the video there is.
    expect((await get(id)).done).toBe(true);
    expect((await finish(id)).json.photos).toEqual(json.photos);
  });

  it("throw out parts that don't fit the file", async () => {
    const id = crypto.randomUUID();
    await put(id, 0, cut(0));
    await put(id, 1, cut(1).subarray(0, 1000));
    await put(id, 2, cut(2));
    expect((await finish(id)).status).toBe(409);
    expect((await get(id)).parts).toEqual([0, 2]);
  });

  it("have limits", async () => {
    const id = crypto.randomUUID();
    expect((await put(id, 0, Buffer.alloc(UPLOAD_PART_BYTES + 1))).status).toBe(400);
    expect((await put(id, Math.ceil(MAX_VIDEO_BYTES / UPLOAD_PART_BYTES), "x")).status).toBe(400);
    expect((await put(id, "../0", "x")).status).toBe(400);
    expect((await put("../../uploads", 0, "x")).status).toBe(400);
    expect((await get(id)).parts).toEqual([]);
    expect((await finish(id, MAX_VIDEO_BYTES + 1)).status).toBe(413);
  });

  it("belong to one account and go after a week", async () => {
    const id = crypto.randomUUID();
    await put(id, 0, cut(0));
    const other = await createUser({ email: "b@example.com", name: "B", password: "long enough pw" });
    await createSession(other.id);
    expect((await get(id)).parts).toEqual([]);
    await createSession(userId);

    const directory = path.join(PARTS_DIR, `${userId}-${id}`);
    await cleanupPartialUploads();
    expect((await get(id)).parts).toEqual([0]);
    const old = Date.now() / 1000 - 8 * 24 * 60 * 60;
    fs.utimesSync(directory, old, old);
    await cleanupPartialUploads();
    expect(fs.existsSync(directory)).toBe(false);
  });

  it("work the same for the apps", async () => {
    const { token } = await createApiToken(userId, "Phone");
    const headers = { Authorization: `Bearer ${token}` };
    const id = crypto.randomUUID();
    const jpeg = new Uint8Array(await makeJpeg(200, 100));
    const params = Promise.resolve({ id, part: "0" });
    const request = () => new Request("http://localhost/", { method: "PUT", headers, body: jpeg });
    expect((await putApiPart(request(), { params })).status).toBe(204);
    expect((await putApiPart(new Request("http://localhost/", { method: "PUT", body: jpeg }), { params })).status).toBe(401);

    const form = new FormData();
    for (const [name, value] of Object.entries({ uploadId: id, fileName: "a.jpg", mimeType: "image/jpeg", size: jpeg.length })) {
      form.set(name, String(value));
    }
    const response = await postMedia(new Request("http://localhost/", { method: "POST", headers, body: form }), {
      params: Promise.resolve({ id: String(stepId) }),
    });
    expect(response.status).toBe(201);
    expect((await response.json()).photo.clientUuid).toBe(id);
    const now = await apiStatus(new Request("http://localhost/", { headers }), { params: Promise.resolve({ id }) });
    expect(await now.json()).toMatchObject({ parts: [], done: true });
  });
});
