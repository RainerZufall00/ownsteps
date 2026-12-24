import "server-only";

import { Worker } from "node:worker_threads";
import sharp from "sharp";

/** ISO media brands that promise HEVC-coded images. AVIF has its own. */
const HEVC_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx"]);

/**
 * iPhones take up to 48 megapixels. Decoding needs about 15 bytes per pixel,
 * and a small file can claim any size.
 */
const MAX_PIXELS = 64_000_000;

/** 48 megapixels take about 6 s on a desktop CPU; small servers are slower. */
const TIMEOUT_MS = 120_000;

/** Whether the file is a HEIC photo like the iPhone's, which sharp can't decode. */
export function isHevcImage(buffer: Buffer) {
  if (buffer.toString("latin1", 4, 8) !== "ftyp") return false;
  const end = Math.min(buffer.readUInt32BE(0), buffer.length);
  // The main brand, four bytes of version, then the compatible brands.
  for (let offset = 8; offset + 4 <= end; offset += 4) {
    if (offset !== 12 && HEVC_BRANDS.has(buffer.toString("latin1", offset, offset + 4))) return true;
  }
  return false;
}

/**
 * The EXIF block of a HEIC photo, for exifr, which finds it in fewer files by
 * itself: it gives up on those with long brand lists and on 10-bit photos.
 */
export async function heicExif(file: Buffer): Promise<Buffer | null> {
  const { exif } = await sharp(file, { failOn: "none" }).metadata();
  if (!exif) return null;
  // The TIFF structure exifr wants follows a prefix that varies by camera.
  const start = Math.min(
    ...["II*\0", "MM\0*"].map((mark) => exif.subarray(0, 32).indexOf(mark, 0, "latin1")).filter((at) => at >= 0),
  );
  return Number.isFinite(start) ? exif.subarray(start) : null;
}

/**
 * Runs in a thread of its own: decoding takes seconds and would hold up every
 * other request, and WebAssembly memory is only given back when the thread
 * ends. As text rather than a file, so the bundler leaves it alone; `require`
 * then starts at the working directory, and next.config.ts puts the package
 * into the standalone build.
 */
const DECODER = `
const { parentPort, workerData } = require("node:worker_threads");
const { HeifDecoder } = require("libheif-js/wasm-bundle");
const images = new HeifDecoder().decode(workerData.file);
const image = images.find((candidate) => candidate.is_primary()) ?? images[0];
if (!image) throw new Error("No image in the HEIC file.");
const width = image.get_width();
const height = image.get_height();
if (!(width * height <= workerData.maxPixels)) throw new Error("HEIC image too large: " + width + "x" + height);
const tiff = new Uint8Array(workerData.headBytes + width * height * 4);
image.display({ data: tiff.subarray(workerData.headBytes), width, height }, (done) => {
  if (!done) throw new Error("HEIC image could not be decoded.");
  parentPort.postMessage({ width, height, tiff }, [tiff.buffer]);
});
`;

type Decoded = { width: number; height: number; tiff: Uint8Array };

function runDecoder(file: Buffer, headBytes: number) {
  return new Promise<Decoded>((resolve, reject) => {
    const worker = new Worker(DECODER, {
      eval: true,
      workerData: { file, headBytes, maxPixels: MAX_PIXELS },
    });
    const timeout = setTimeout(() => void worker.terminate(), TIMEOUT_MS);
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", () => {
      clearTimeout(timeout);
      // Without effect once a photo or an error has come.
      reject(new Error("HEIC decoding was cut off."));
    });
  });
}

const TIFF_SHORT = 3;
const TIFF_LONG = 4;
const TIFF_UNDEFINED = 7;
const TIFF_TAGS = 12;
/** Header, directory (count, entries, end mark) and the four bit depths. */
const TIFF_HEAD_BYTES = 8 + 2 + TIFF_TAGS * 12 + 4 + 8;

/** Fills in the head of an uncompressed RGBA TIFF; the pixels follow it. */
function writeTiffHead(tiff: Buffer, width: number, height: number, icc: Buffer) {
  const bitDepths = TIFF_HEAD_BYTES - 8;
  const pixels = TIFF_HEAD_BYTES + icc.length;
  // Tag, type, count, value or offset – in ascending order, as TIFF wants it.
  const tags = [
    [256, TIFF_LONG, 1, width],
    [257, TIFF_LONG, 1, height],
    [258, TIFF_SHORT, 4, bitDepths],
    [259, TIFF_SHORT, 1, 1], // Uncompressed
    [262, TIFF_SHORT, 1, 2], // RGB
    [273, TIFF_LONG, 1, pixels],
    [277, TIFF_SHORT, 1, 4], // Samples per pixel
    [278, TIFF_LONG, 1, height], // All rows in one strip
    [279, TIFF_LONG, 1, width * height * 4],
    [284, TIFF_SHORT, 1, 1], // Samples side by side
    [338, TIFF_SHORT, 1, 2], // The fourth one is alpha
    ...(icc.length > 0 ? [[34675, TIFF_UNDEFINED, icc.length, TIFF_HEAD_BYTES]] : []),
  ];
  tiff.write("II*\0", 0, "latin1");
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(tags.length, 8);
  tags.forEach(([tag, type, count, value], index) => {
    const entry = 10 + index * 12;
    tiff.writeUInt16LE(tag, entry);
    tiff.writeUInt16LE(type, entry + 2);
    tiff.writeUInt32LE(count, entry + 4);
    // A short sits in the first two of the four bytes – little-endian, so the same.
    tiff.writeUInt32LE(value, entry + 8);
  });
  for (let sample = 0; sample < 4; sample++) tiff.writeUInt16LE(8, bitDepths + sample * 2);
  icc.copy(tiff, TIFF_HEAD_BYTES);
}

/** One photo at a time: a 48-megapixel one briefly takes about 700 MB. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * Turns a HEVC-coded HEIC into an upright TIFF that sharp can read. sharp's
 * prebuilt binaries come without an HEVC decoder. TIFF, because it carries
 * the color profile along: iPhones write Display P3, and without its profile
 * sharp would take the colors for sRGB and they'd come out pale.
 */
export function decodeHeic(file: Buffer): Promise<Buffer> {
  const result = queue.then(async () => {
    // sharp still reads the file's header.
    const icc = (await sharp(file, { failOn: "none" }).metadata()).icc ?? Buffer.alloc(0);
    // TIFF offsets are even.
    const profile = Buffer.concat([icc, Buffer.alloc(icc.length % 2)]);
    const { width, height, tiff } = await runDecoder(file, TIFF_HEAD_BYTES + profile.length);
    const image = Buffer.from(tiff.buffer, tiff.byteOffset, tiff.byteLength);
    writeTiffHead(image, width, height, profile);
    return image;
  });
  queue = result.catch(() => {});
  return result;
}
