/** Enough of a file for `isHevcImage`. */
const HEAD_BYTES = 256;

/** ISO media brands that promise HEVC-coded images. AVIF has its own. */
const HEVC_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx"]);

/**
 * Whether a file starts like an iPhone's HEIC photo. sharp's prebuilt binaries
 * ship without an HEVC decoder (licensing), so the server can only refuse it –
 * after the whole file has travelled there. The name and type don't settle it:
 * browsers leave the type empty where the system doesn't know the format.
 */
export function isHevcImage(head: Uint8Array) {
  const at = (start: number) => String.fromCharCode(...head.subarray(start, start + 4));
  if (at(4) !== "ftyp") return false;
  const size = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(0);
  // The main brand, four bytes of version, then the compatible brands.
  for (let offset = 8; offset + 4 <= Math.min(size, head.length); offset += 4) {
    if (offset !== 12 && HEVC_BRANDS.has(at(offset))) return true;
  }
  return false;
}

/** The same for a file picked in the browser; reads only its start. */
export async function isHevcFile(file: File) {
  return isHevcImage(new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()));
}
