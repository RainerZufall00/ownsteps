import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { decodeHeic, isHevcImage } from "@/lib/heic";
import { photoDir, processUpload, variantPath } from "@/lib/images";
import { makeJpeg } from "./helpers/exif";

/**
 * An HEVC-coded photo: 96×64, stored lying and shown upright, in Display P3,
 * with GPS position and time. Upright, the upper half is pure sRGB red.
 * sharp can't write one, hence the file (made with Python's pillow-heif). It
 * is one of those exifr doesn't recognize by itself.
 */
const heic = fs.readFileSync(path.join(__dirname, "fixtures/iphone.heic"));

/** The `ftyp` box a file of this format starts with. */
function ftyp(major: string, ...compatible: string[]) {
  const box = Buffer.from(`....ftyp${major}....${compatible.join("")}`);
  box.writeUInt32BE(box.length);
  return box;
}

describe("isHevcImage", () => {
  it("recognizes iPhone photos by their brands", () => {
    expect(isHevcImage(heic)).toBe(true);
    // Some encoders only name the container first.
    expect(isHevcImage(ftyp("mif1", "miaf", "heic"))).toBe(true);
  });

  it("leaves formats sharp reads to sharp", async () => {
    const pixel = sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } });
    expect(isHevcImage(await makeJpeg(8, 8))).toBe(false);
    expect(isHevcImage(await pixel.avif().toBuffer())).toBe(false);
  });

  it("copes with short files and brands outside the box", () => {
    expect(isHevcImage(Buffer.alloc(0))).toBe(false);
    expect(isHevcImage(Buffer.from("....ftyp"))).toBe(false);
    expect(isHevcImage(Buffer.concat([ftyp("avif", "mif1"), Buffer.from("heic")]))).toBe(false);
  });
});

describe("HEIC uploads", () => {
  it("become an upright photo with place, time and the unchanged original", async () => {
    const meta = await processUpload(heic);
    expect([meta.width, meta.height]).toEqual([64, 96]);
    expect(meta.lat).toBeCloseTo(60.39299, 4);
    expect(meta.lon).toBeCloseTo(5.32415, 4);
    expect(meta.takenAt).toBe(new Date(2025, 6, 1, 12, 30, 0).getTime());

    const large = await sharp(variantPath(meta.storageKey, "large")).metadata();
    expect([large.format, large.width, large.height]).toEqual(["webp", 64, 96]);
    const original = fs.readFileSync(path.join(photoDir(meta.storageKey), "original"));
    expect(original.equals(heic)).toBe(true);
  });

  it("keep their colors", async () => {
    const { data } = await sharp(await decodeHeic(heic))
      .extract({ left: 24, top: 16, width: 1, height: 1 })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    // Taken for sRGB, Display P3's values for this red would be 234, 51, 35.
    expect(data[0]).toBeGreaterThan(248);
    expect(data[1]).toBeLessThan(16);
    expect(data[2]).toBeLessThan(16);
  });

  it("don't hold up the next one when broken", async () => {
    const broken = decodeHeic(heic.subarray(0, heic.length / 2));
    const intact = decodeHeic(heic);
    await expect(broken).rejects.toThrow();
    expect((await intact).toString("latin1", 0, 2)).toBe("II");
  });
});
