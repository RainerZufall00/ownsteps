import "zod-openapi";
import { z } from "zod";
import {
  CAPTION_MAX_LENGTH,
  TRIP_SUMMARY_MAX_LENGTH,
  TRIP_TITLE_MAX_LENGTH,
  VIEW_BATCH_MAX,
} from "@/lib/limits";
import { reactionInput, travelLegSchema, travelLegsInput } from "@/lib/schemas";

/**
 * Shapes of `/api/v1`. The response schemas document what the serializers
 * in `serialize.ts` produce (their types are derived from these), the request
 * schemas are parsed by the routes. Both feed the OpenAPI document, from
 * which the iOS app generates its client.
 */

const isoDateTime = z.iso.datetime({ offset: true });
const isoDate = z.iso.date();
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);

// ── Responses ───────────────────────────────────────────────────────────

export const photoSchema = z
  .object({
    id: z.number().int(),
    width: z.number().int(),
    height: z.number().int(),
    /** Tiny JPEG as data URI for a blur-up while loading. */
    placeholder: z.string().nullable(),
    caption: z.string().nullable(),
    mediaType: z.enum(["photo", "video"]),
    durationMs: z.number().int().nullable(),
    takenAt: isoDateTime.nullable(),
    lat: z.number().nullable(),
    lon: z.number().nullable(),
    clientUuid: z.string().nullable(),
    /** Changes whenever the files do – cache them by it, not by `id`. */
    fileKey: z.string(),
  })
  .meta({
    id: "Photo",
    description:
      "A photo or video. Files: GET /api/v1/photos/{id}/{thumb|medium|large|video}.",
  });

export const commentSchema = z
  .object({
    id: z.number().int(),
    stepId: z.number().int(),
    authorName: z.string(),
    body: z.string(),
    createdAt: isoDateTime,
    /** The comment this one answers. Threads are one level deep. Left out by servers before 0.7.1. */
    parentId: z.number().int().nullable().optional(),
    /** Written with an author's account, for the badge. Left out by servers before 0.7.1. */
    fromAuthor: z.boolean().optional(),
    /**
     * Written by the account or reader device asking – by identity, not by
     * name. Optional for servers before 0.6; clients then compare names.
     */
    isOwn: z.boolean().optional().meta({
      description:
        "Whether the caller wrote it (same account or reader device). Missing on servers before 0.6.",
    }),
  })
  .meta({ id: "Comment" });

export const stepSchema = z
  .object({
    id: z.number().int(),
    tripId: z.number().int(),
    clientUuid: z.string().nullable(),
    body: z.string(),
    placeName: z.string().nullable(),
    countryCode: z.string().nullable(),
    lat: z.number().nullable(),
    lon: z.number().nullable(),
    occurredAt: isoDateTime,
    updatedAt: isoDateTime,
    photos: z.array(photoSchema),
    comments: z.array(commentSchema),
    /**
     * How many readers (app devices and share-link visitors) have seen the
     * step. Authors only, and only in a trip's detail – left out otherwise
     * and by older servers (feature `step-views`).
     */
    viewCount: z.number().int().optional(),
  })
  .meta({
    id: "Step",
    description: "Steps are returned oldest first, like the data model; the app reverses for display.",
  });

const shareSchema = z
  .object({
    enabled: z.boolean(),
    /** The trip's share link – also the invite link for readers. */
    url: z.string(),
    hasPassword: z.boolean(),
  })
  .meta({ id: "Share", description: "Only included for authors." });

export const tripSchema = z
  .object({
    id: z.number().int(),
    title: z.string(),
    summary: z.string().nullable(),
    startDate: isoDate.nullable(),
    endDate: isoDate.nullable(),
    coverPhotoId: z.number().int().nullable(),
    stepCount: z.number().int(),
    photoCount: z.number().int(),
    firstStepAt: isoDateTime.nullable(),
    lastStepAt: isoDateTime.nullable(),
    updatedAt: isoDateTime,
    share: shareSchema.optional(),
    /**
     * The photo behind `coverPhotoId`, so a list can show it without loading
     * the trip. Left out when there is none – and by older servers.
     */
    cover: photoSchema.optional(),
  })
  .meta({ id: "Trip" });

export const tripDetailSchema = tripSchema
  .extend({ steps: z.array(stepSchema) })
  .meta({ id: "TripDetail" });

export const tripListSchema = z
  .object({ items: z.array(tripSchema), nextCursor: z.string().nullable() })
  .meta({ id: "TripList" });

export const userSchema = z
  .object({ id: z.number().int(), name: z.string(), email: z.string() })
  .meta({ id: "User" });

export const mePatchSchema = z.object({ name: z.string() }).meta({ id: "MePatch" });

const viewerSchema = z
  .object({
    id: z.number().int(),
    tripId: z.number().int(),
    name: z.string(),
    deviceName: z.string().nullable(),
    createdAt: isoDateTime,
    lastSeenAt: isoDateTime.nullable(),
  })
  .meta({ id: "Viewer" });

export const viewerListSchema = z
  .object({ items: z.array(viewerSchema), nextCursor: z.string().nullable() })
  .meta({ id: "ViewerList" });

export const meSchema = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.literal("author"), user: userSchema }),
    z.object({ kind: z.literal("viewer"), viewer: viewerSchema }),
  ])
  .meta({ id: "Me" });

export const authorTokenSchema = z
  .object({ token: z.string(), user: userSchema })
  .meta({ id: "AuthorToken" });

export const viewerTokenSchema = z
  .object({ token: z.string(), viewer: viewerSchema, trip: tripSchema })
  .meta({ id: "ViewerToken" });

export const trackSchema = z
  .object({
    id: z.number().int(),
    tripId: z.number().int(),
    /** The file's name. */
    name: z.string(),
    /** Null if the file has no times. */
    startedAt: isoDateTime.nullable(),
    endedAt: isoDateTime.nullable(),
  })
  .meta({ id: "Track", description: "An imported GPX file." });

export const routeSchema = z
  .object({
    /** Switched on per trip. While it's off, `lines` is empty. */
    enabled: z.boolean(),
    /**
     * What the map draws instead of a straight line from step to step. Empty
     * while the trip shows none.
     */
    lines: z.array(
      z
        .object({
          style: z.enum(["solid", "dashed"]),
          /** `[longitude, latitude]` pairs, like GeoJSON. */
          points: z.array(z.array(z.number())),
        })
        .meta({ id: "RouteLine" }),
    ),
    /** Some roads come from FOSSGIS's routing service; the map must credit it. */
    creditRouting: z.boolean(),
    /** Authors only, also while it's switched off. */
    tracks: z.array(trackSchema).optional(),
    /** Authors only: the chosen means of travel, by the step they lead to. */
    legs: z
      .array(z.object({ stepId: z.number().int(), legs: z.array(travelLegSchema) }).meta({ id: "StepLegs" }))
      .optional(),
  })
  .meta({
    id: "Route",
    description:
      "The way through a trip. Its own resource, not part of the trip: generated clients of " +
      "older app versions refuse objects with fields they don't know.",
  });

const changeSchema = z
  .object({
    seq: z.number().int(),
    tripId: z.number().int(),
    entity: z.enum(["trip", "step", "photo", "comment"]),
    entityId: z.number().int(),
    /** Deleting a trip or step implies its children. */
    op: z.enum(["upsert", "delete"]),
    at: isoDateTime,
  })
  .meta({ id: "Change" });

export const changeFeedSchema = z
  .object({
    /** Pass as `since` next time. */
    cursor: z.number().int(),
    hasMore: z.boolean(),
    changes: z.array(changeSchema),
  })
  .meta({ id: "ChangeFeed" });

export const infoSchema = z
  .object({
    name: z.string(),
    version: z.string(),
    apiVersion: z.literal(1),
    /** The oldest app version this server works with. */
    minAppVersion: z.string(),
    /** False until the first account exists – setup happens in the web UI. */
    setupComplete: z.boolean(),
    /**
     * IANA time zone the server reads EXIF times in ([E12]). Clients format
     * dates and count trip days in it, so they match the web.
     */
    timeZone: z.string(),
    auth: z.object({
      password: z.boolean(),
      oidc: z.boolean(),
      oidcLabel: z.string().nullable(),
    }),
    features: z.array(z.string()),
  })
  .meta({ id: "Info" });

export const problemSchema = z
  .object({
    type: z.string().meta({ example: "urn:ownsteps:problem:trip_not_found" }),
    title: z.string(),
    status: z.number().int(),
    code: z.string(),
    detail: z.string().optional(),
  })
  .meta({ id: "Problem", description: "RFC 9457 problem details." });

// ── Requests ────────────────────────────────────────────────────────────

export const tokenRequestSchema = z
  .object({
    email: z.string(),
    password: z.string(),
    deviceName: z.string().max(100),
  })
  .meta({ id: "TokenRequest" });

export const oidcExchangeSchema = z
  .object({ code: z.string(), codeVerifier: z.string().min(43).max(128) })
  .meta({ id: "OidcExchange" });

export const tripCreateSchema = z
  .object({
    title: z.string().max(TRIP_TITLE_MAX_LENGTH, { error: "trip_title_too_long" }),
    summary: z.string().max(TRIP_SUMMARY_MAX_LENGTH, { error: "trip_summary_too_long" }).nullish(),
    startDate: isoDate.nullish(),
    endDate: isoDate.nullish(),
  })
  .meta({ id: "TripCreate" });

export const tripPatchSchema = z
  .object({
    title: z.string().max(TRIP_TITLE_MAX_LENGTH, { error: "trip_title_too_long" }).optional(),
    summary: z.string().max(TRIP_SUMMARY_MAX_LENGTH, { error: "trip_summary_too_long" }).nullish(),
    startDate: isoDate.nullish(),
    endDate: isoDate.nullish(),
    /** Switch sharing on or off. The share password stays web-only. */
    shareEnabled: z.boolean().optional(),
    /** Draw the real way on the map, for everyone who sees the trip (feature `route`). */
    showRoute: z.boolean().optional(),
    /** Let everyone who sees the trip react to its steps (feature `reactions`). */
    showReactions: z.boolean().optional(),
  })
  .meta({ id: "TripPatch" });

export const stepCreateSchema = z
  .object({
    /** UUID chosen by the app; sending the same one again returns the existing step. */
    clientUuid: z.uuid().optional(),
    body: z.string().default(""),
    placeName: z.string().nullish(),
    lat: latitude.nullish(),
    lon: longitude.nullish(),
    occurredAt: isoDateTime.optional(),
    /** False keeps the step a draft until its first photo arrives. */
    publish: z.boolean().default(true),
    /** How they got here from the step before (feature `route`). */
    legs: travelLegsInput.optional(),
  })
  .meta({ id: "StepCreate" });

export const stepPatchSchema = z
  .object({
    body: z.string().optional(),
    placeName: z.string().nullish(),
    lat: latitude.nullish(),
    lon: longitude.nullish(),
    /** Changes the date only; the time of day from the photos is kept. */
    occurredDate: isoDate.optional(),
  })
  .meta({ id: "StepPatch" });

export const photoPatchSchema = z
  .object({ caption: z.string().max(CAPTION_MAX_LENGTH).nullable() })
  .meta({ id: "PhotoPatch" });

export const commentCreateSchema = z
  .object({
    body: z.string(),
    /** Ignored – authors comment under their account name, viewers under theirs. */
    authorName: z.string().optional(),
    /** The comment being answered; an answer to an answer joins its thread. */
    parentId: z.number().int().nullable().optional(),
  })
  .meta({ id: "CommentCreate" });

export const redeemSchema = z
  .object({
    /** The share link, or just its token. */
    shareLink: z.string(),
    password: z.string().optional(),
    /** Shown to the authors and used for comments. */
    name: z.string(),
    deviceName: z.string().max(100).optional(),
  })
  .meta({ id: "Redeem" });

export const stepViewsSchema = z
  .object({
    /** Steps of this trip the reader has seen; unknown ones are ignored. */
    stepIds: z.array(z.number().int()).min(1).max(VIEW_BATCH_MAX),
  })
  .meta({ id: "StepViews" });

export const reactionSchema = reactionInput.meta({ id: "ReactionSet" });

// Reactions are plain strings in answers: a kind added later must not break
// an installed app. Apps skip the ones they don't know.
export const tripReactionsSchema = z
  .object({
    /** Switched on per trip. While it's off, `steps` is empty and reacting is refused. */
    enabled: z.boolean(),
    /** Only steps somebody reacted to. */
    steps: z.array(
      z
        .object({
          stepId: z.number().int(),
          counts: z.array(
            z
              .object({ reaction: z.string(), count: z.number().int() })
              .meta({ id: "ReactionCount" }),
          ),
          /** The caller's own reaction, missing if there is none. */
          mine: z.string().optional(),
          /** Authors only. No name for visitors of the share link. */
          people: z
            .array(
              z
                .object({ reaction: z.string(), name: z.string().optional() })
                .meta({ id: "ReactionPerson" }),
            )
            .optional(),
        })
        .meta({ id: "StepReactions" }),
    ),
  })
  .meta({ id: "TripReactions" });

const recapStretch = { stepId: z.number().int(), meters: z.number().int() };

export const recapSchema = z
  .object({
    /** Missing for a trip without steps and dates. */
    days: z.number().int().optional(),
    /** ISO codes in the order the countries were reached. */
    countries: z.array(z.string()),
    places: z.number().int(),
    photos: z.number().int(),
    videos: z.number().int(),
    distance: z
      .object({
        meters: z.number().int(),
        /** Some of it is only a straight line. */
        estimated: z.boolean(),
        /** Longest first; empty while the way isn't shown. */
        byMode: z.array(
          z
            .object({
              by: z.string().meta({
                description: "A means of travel as in `TravelLeg`, `track` for a recorded way or `unknown`.",
              }),
              meters: z.number().int(),
            })
            .meta({ id: "RecapMode" }),
        ),
      })
      .meta({ id: "RecapDistance" }),
    /** The step farthest from the first one, in a straight line. */
    farthest: z.object(recapStretch).meta({ id: "RecapFarthest" }).optional(),
    /** The longest straight line between two steps in a row. */
    longestLeg: z
      .object({ fromStepId: z.number().int(), ...recapStretch })
      .meta({ id: "RecapLeg" })
      .optional(),
    /** The step with the most reactions. */
    favourite: z
      .object({ stepId: z.number().int(), reactions: z.number().int() })
      .meta({ id: "RecapFavourite" })
      .optional(),
  })
  .meta({ id: "Recap" });

export const immichStatusSchema = z
  .object({
    /** Whether this author connected Immich (done in the web settings). */
    connected: z.boolean(),
    state: z.enum(["idle", "running", "done", "failed"]),
    /** Photos and videos sent so far, of `total`. */
    done: z.number().int(),
    total: z.number().int(),
    /** The album in Immich, once done. */
    albumUrl: z.string().nullable(),
    /** Why it failed, in the request's language. */
    error: z.string().nullable(),
  })
  .meta({ id: "ImmichStatus" });

export const immichConnectionSchema = z
  .object({
    connected: z.boolean(),
    /** The Immich address, once connected. */
    url: z.string().nullable(),
    /** The Immich account the key belongs to. */
    name: z.string().nullable(),
    /** Why the stored connection doesn't work right now, in the request's language. */
    problem: z.string().nullable(),
  })
  .meta({ id: "ImmichConnection" });

export const immichConnectSchema = z
  .object({
    url: z.string().min(1).max(500),
    apiKey: z.string().min(1).max(500),
  })
  .meta({ id: "ImmichConnect" });

export const mediaUploadSchema = z
  .object({
    file: z
      .string()
      .meta({ format: "binary", description: "Photo or video, one per request; left out with `uploadId`." })
      .optional(),
    uploadId: z
      .string()
      .meta({ description: "Instead of `file`: a file sent in parts before. Needs `fileName`, `mimeType` and `size`." })
      .optional(),
    fileName: z.string().optional(),
    mimeType: z.string().optional(),
    size: z.string().meta({ description: "The whole file in bytes." }).optional(),
    poster: z
      .string()
      .meta({ format: "binary", description: "Videos only: JPEG poster frame." })
      .optional(),
    durationMs: z.string().meta({ description: "Videos only: length in ms." }).optional(),
    clientUuid: z.string().meta({ description: "Makes retries idempotent." }).optional(),
    caption: z.string().meta({ description: "Shown below the photo or video." }).optional(),
    batch: z
      .string()
      .meta({ description: "Same for all photos added together (up to 100 characters); with `batchIndex` they keep their order however they arrive." })
      .optional(),
    batchIndex: z.string().meta({ description: "The photo's place in its `batch`, from 0." }).optional(),
  })
  .meta({ id: "MediaUpload" });

export const uploadStatusSchema = z
  .object({
    partBytes: z.number().int().meta({ description: "Size of every part but the last." }),
    parts: z.array(z.number().int()).meta({ description: "Numbers of the parts already stored, from 0." }),
    done: z.boolean().meta({ description: "The photo or video exists already." }),
  })
  .meta({ id: "UploadStatus" });

export const legsSchema = z
  .object({
    /** In the order they were travelled; empty: not said. */
    legs: travelLegsInput,
  })
  .meta({ id: "LegsUpdate" });

export const photoOrderSchema = z
  .object({
    photoIds: z
      .array(z.number().int())
      .meta({ description: "The step's photos in their new order; ones left out follow at the end." }),
  })
  .meta({ id: "PhotoOrder" });

export const trackUploadSchema = z
  .object({
    file: z.string().meta({ format: "binary", description: "A GPX file." }),
    trimEnds: z
      .enum(["true", "false"])
      .meta({ description: "Cut off the first and last 500 m (default: true)." })
      .optional(),
  })
  .meta({ id: "TrackUpload" });

export const coverUploadSchema = z
  .object({ file: z.string().meta({ format: "binary" }) })
  .meta({ id: "CoverUpload" });

export type PhotoDto = z.infer<typeof photoSchema>;
export type CommentDto = z.infer<typeof commentSchema>;
export type StepDto = z.infer<typeof stepSchema>;
export type TripDto = z.infer<typeof tripSchema>;
export type TripDetailDto = z.infer<typeof tripDetailSchema>;
export type ViewerDto = z.infer<typeof viewerSchema>;
export type UserDto = z.infer<typeof userSchema>;
export type ChangeDto = z.infer<typeof changeSchema>;
export type TrackDto = z.infer<typeof trackSchema>;
export type RouteDto = z.infer<typeof routeSchema>;
export type RecapDto = z.infer<typeof recapSchema>;
export type TripReactionsDto = z.infer<typeof tripReactionsSchema>;
export type InfoDto = z.infer<typeof infoSchema>;
