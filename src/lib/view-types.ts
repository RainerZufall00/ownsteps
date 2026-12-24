import type { Comment, Photo, Step, Trip } from "@/db/schema";
import type { RouteLine, TravelMode } from "./route-geometry";

/**
 * Serializable shapes passed from server to client components, and the
 * mappers that make them. Only the fields needed for display – storage_key,
 * GPS & co. stay on the server.
 */

export type ViewPhoto = Pick<
  Photo,
  "id" | "width" | "height" | "placeholder" | "caption" | "durationMs"
> & {
  /** For "video" the image sizes show the poster frame, the file sits next to them. */
  mediaType: "photo" | "video";
};

export type ViewComment = Pick<Comment, "id" | "authorName" | "body" | "createdAt" | "parentId"> & {
  /** Written with an author's account, not by a guest or reader. */
  fromAuthor: boolean;
};

/** The row a `ViewComment` is made from. */
type CommentRow = Omit<ViewComment, "fromAuthor"> & Pick<Comment, "userId">;

export type ViewStep = Pick<Step, "id" | "body" | "lat" | "lon" | "placeName" | "occurredAt"> & {
  photos: ViewPhoto[];
  comments: ViewComment[];
};

export type ViewTrip = Pick<Trip, "id" | "title" | "summary"> & {
  /** ISO date ("2026-07-01"), set by hand – determines the first trip day. */
  startDate: string | null;
  /** ISO date, set by hand – the end of the date range ([E14]). */
  endDate: string | null;
};

/** What a step can be reacted to with, in the order shown ([E23]). */
export const REACTIONS = ["heart", "thumbs_up", "laugh", "wow"] as const;
export type Reaction = (typeof REACTIONS)[number];
export const REACTION_EMOJI: Record<Reaction, string> = {
  heart: "❤️",
  thumbs_up: "👍",
  laugh: "😂",
  wow: "😮",
};

/** Beside the means of travel in the recap ([E26]). */
export const TRAVEL_MODE_EMOJI: Record<TravelMode | "track", string> = {
  car: "🚗",
  bike: "🚲",
  foot: "🥾",
  train: "🚆",
  ship: "⛴️",
  flight: "✈️",
  track: "📍",
};

/** The reactions to one step, as one person sees them. */
export type ViewReactions = {
  counts: Partial<Record<Reaction, number>>;
  mine: Reaction | null;
  /** Authors only: who reacted. No name for visitors of the share link. */
  people?: { reaction: Reaction; name: string | null }[];
};

/** What the map draws between the steps ([E22]). */
export type ViewRoute = {
  /** Empty: straight lines from step to step. */
  lines: RouteLine[];
  /** Whether some of it comes from the routing service, which must be credited. */
  roads: boolean;
};

/** A place search hit (`/api/geocode/search`). */
export type PlaceHit = { id: string; name: string; lat: number; lon: number };

/** A looked-up place name (`/api/geocode`). */
export type PlaceInfo = { placeName: string | null; countryCode: string | null };

/** What `/api/upload` answers the web editor. */
export type UploadResult = {
  photos: ViewPhoto[];
  /** Files that didn't make it, with the reason in the user's language. */
  failed: { name: string; reason: string }[];
  /** What the step took over from the media. */
  derived: {
    lat: number | null;
    lon: number | null;
    /** As the date field shows it, in the server's time zone ([E12]). */
    occurredDate: string | null;
    placeName: string | null;
  };
};

export function toViewPhoto(photo: ViewPhoto): ViewPhoto {
  return {
    id: photo.id,
    width: photo.width,
    height: photo.height,
    placeholder: photo.placeholder,
    caption: photo.caption,
    mediaType: photo.mediaType,
    durationMs: photo.durationMs,
  };
}

export function toViewComment(comment: CommentRow): ViewComment {
  return {
    id: comment.id,
    authorName: comment.authorName,
    body: comment.body,
    createdAt: comment.createdAt,
    parentId: comment.parentId,
    fromAuthor: comment.userId !== null,
  };
}

/** Each comment with its answers. An answer whose comment is gone stands alone. */
export function commentThreads(comments: ViewComment[]) {
  const ids = new Set(comments.map((comment) => comment.id));
  const isAnswer = (comment: ViewComment) =>
    comment.parentId !== null && ids.has(comment.parentId);
  return comments
    .filter((comment) => !isAnswer(comment))
    .map((comment) => ({
      comment,
      answers: comments.filter((other) => isAnswer(other) && other.parentId === comment.id),
    }));
}

export function toViewStep(
  step: Omit<ViewStep, "comments"> & { comments?: CommentRow[] },
): ViewStep {
  return {
    id: step.id,
    body: step.body,
    lat: step.lat,
    lon: step.lon,
    placeName: step.placeName,
    occurredAt: step.occurredAt,
    photos: step.photos.map(toViewPhoto),
    comments: (step.comments ?? []).map(toViewComment),
  };
}

export function toViewTrip(trip: ViewTrip): ViewTrip {
  return {
    id: trip.id,
    title: trip.title,
    summary: trip.summary,
    startDate: trip.startDate,
    endDate: trip.endDate,
  };
}
