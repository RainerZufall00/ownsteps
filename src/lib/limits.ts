/**
 * Every limit on what users enter or upload, in one place. Deliberately
 * without `server-only`: the forms check the same values in the browser
 * already, and texts show them (see `LIMIT_PARAMS`) – so a limit is changed
 * here and nowhere else.
 *
 * Uploads are streamed to disk (`parseMultipart`) and videos moved into place,
 * so the video limit is about disk space and upload time, not memory. Images
 * are read whole for sharp – 25 MB at most.
 */
const MB = 1024 * 1024;

const MAX_IMAGE_MB = 25;
const MAX_VIDEO_MB = 400;
const MAX_TRACK_MB = 25;
export const MAX_IMAGE_BYTES = MAX_IMAGE_MB * MB;
export const MAX_VIDEO_BYTES = MAX_VIDEO_MB * MB;

/**
 * Larger files are sent in parts of this size ([E25]) – small enough for the
 * usual limits of a reverse proxy. The server tells the apps; an upload begun
 * with another size starts over.
 */
export const UPLOAD_PART_BYTES = 8 * MB;

export const MAX_TRACK_BYTES = MAX_TRACK_MB * MB;
/** GPX files per trip. */
export const MAX_TRACKS = 20;
export const TRACK_NAME_MAX_LENGTH = 100;
/** Means of travel from one step to the next. */
export const MAX_LEGS = 10;
export const STOP_NAME_MAX_LENGTH = 200;

/** Image formats the server decodes; also the cover picker's `accept`. */
export const ACCEPTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/heic",
  "image/heif",
  "image/tiff",
] as const;

export const COMMENT_MAX_LENGTH = 1500;
export const NAME_MAX_LENGTH = 60;
export const CAPTION_MAX_LENGTH = 500;
export const TRIP_TITLE_MAX_LENGTH = 120;
export const TRIP_SUMMARY_MAX_LENGTH = 500;
export const PASSWORD_MIN_LENGTH = 10;
/** Guessing is braked (services/share.ts), but 4 digits were still too few. */
export const SHARE_PASSWORD_MIN_LENGTH = 8;
/** Steps one request may report as seen (web beacon and app alike). */
export const VIEW_BATCH_MAX = 100;

/** Placeholders every UI text may use, e.g. "at least {passwordMin} characters". */
export const LIMIT_PARAMS = {
  maxImageMb: MAX_IMAGE_MB,
  maxVideoMb: MAX_VIDEO_MB,
  maxTrackMb: MAX_TRACK_MB,
  maxTracks: MAX_TRACKS,
  passwordMin: PASSWORD_MIN_LENGTH,
  sharePasswordMin: SHARE_PASSWORD_MIN_LENGTH,
};
