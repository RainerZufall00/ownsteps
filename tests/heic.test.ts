import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { isHevcFile, isHevcImage } from "@/lib/heic";
import { makeJpeg } from "./helpers/exif";

/** The `ftyp` box a file of this format starts with. */
function ftyp(major: string, ...compatible: string[]) {
  const box = Buffer.concat([
    Buffer.alloc(4),
    Buffer.from(`ftyp${major}`),
    Buffer.alloc(4),
    Buffer.from(compatible.join("")),
  ]);
  box.writeUInt32BE(box.length);
  return box;
}

describe("isHevcImage", () => {
  it("recognizes iPhone photos by their brands", () => {
    expect(isHevcImage(ftyp("heic", "mif1", "MiHB", "miaf", "heic"))).toBe(true);
    // Some encoders only name the container first.
    expect(isHevcImage(ftyp("mif1", "miaf", "heic"))).toBe(true);
  });

  it("lets formats the server reads through", async () => {
    const pixel = sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } });
    expect(isHevcImage(await makeJpeg(8, 8))).toBe(false);
    expect(isHevcImage(await pixel.clone().png().toBuffer())).toBe(false);
    expect(isHevcImage(await pixel.clone().avif().toBuffer())).toBe(false);
  });

  it("copes with short files and brands outside the box", () => {
    expect(isHevcImage(new Uint8Array())).toBe(false);
    expect(isHevcImage(Buffer.from("....ftyp"))).toBe(false);
    expect(isHevcImage(Buffer.concat([ftyp("avif", "mif1"), Buffer.from("heic")]))).toBe(false);
  });

  it("goes by the content of a picked file, not its name or type", async () => {
    const heic = new Uint8Array(ftyp("heic", "mif1"));
    expect(await isHevcFile(new File([heic], "photo.jpg", { type: "image/jpeg" }))).toBe(true);
    expect(await isHevcFile(new File(["x"], "photo.heic", { type: "image/heic" }))).toBe(false);
  });
});
