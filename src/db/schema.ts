import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";
import type { Line, TravelLeg } from "../lib/route-geometry";
import type { Reaction } from "../lib/view-types";

const now = sql`(unixepoch() * 1000)`;

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  /** Empty for accounts created exclusively via OIDC. */
  passwordHash: text("password_hash"),
  /** `sub` from the ID token, stable even if the email changes. */
  oidcSubject: text("oidc_subject").unique(),
  avatarUrl: text("avatar_url"),
  /** The user's Immich server, for sending trips there as albums. */
  immichUrl: text("immich_url"),
  /** Its API key, sealed with the app secret (`sealSecret`). */
  immichApiKey: text("immich_api_key"),
  createdAt: integer("created_at").notNull().default(now),
});

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const trips = sqliteTable("trips", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  summary: text("summary"),
  startDate: text("start_date"),
  endDate: text("end_date"),
  coverPhotoId: integer("cover_photo_id"),
  shareToken: text("share_token").notNull().unique(),
  shareEnabled: integer("share_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  sharePasswordHash: text("share_password_hash"),
  /** Draw the real way instead of straight lines, for everyone who sees the trip ([E22]). */
  showRoute: integer("show_route", { mode: "boolean" }).notNull().default(false),
  /** Whether steps can be reacted to; off hides the reactions, it doesn't delete them ([E23]). */
  showReactions: integer("show_reactions", { mode: "boolean" }).notNull().default(true),
  createdBy: integer("created_by").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: integer("created_at").notNull().default(now),
  updatedAt: integer("updated_at").notNull().default(now),
});

export const steps = sqliteTable(
  "steps",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    /** Deprecated: the timeline shows the place as heading, not this text. */
    title: text("title").notNull().default(""),
    body: text("body").notNull().default(""),
    lat: real("lat"),
    lon: real("lon"),
    placeName: text("place_name"),
    countryCode: text("country_code"),
    /** When it happened (unix ms) – determines the timeline order. */
    occurredAt: integer("occurred_at").notNull(),
    /** Drafts are created when the editor opens and only appear after saving. */
    published: integer("published", { mode: "boolean" })
      .notNull()
      .default(false),
    /** Chosen by the app when a step is created offline; makes retries idempotent. */
    clientUuid: text("client_uuid").unique(),
    createdBy: integer("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull().default(now),
    updatedAt: integer("updated_at").notNull().default(now),
  },
  (t) => [index("steps_trip_idx").on(t.tripId, t.occurredAt)],
);

export const photos = sqliteTable(
  "photos",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    stepId: integer("step_id").references(() => steps.id, {
      onDelete: "cascade",
    }),
    /** Directory name below uploads/, holds the derived sizes. */
    storageKey: text("storage_key").notNull(),
    originalName: text("original_name"),
    /** Optional caption, shown in the fullscreen view. */
    caption: text("caption"),
    /** "photo" or "video" – for videos the image sizes are the poster frame. */
    mediaType: text("media_type", { enum: ["photo", "video"] })
      .notNull()
      .default("photo"),
    /** Videos only: length in milliseconds and the file's MIME type. */
    durationMs: integer("duration_ms"),
    videoMime: text("video_mime"),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    bytes: integer("bytes").notNull().default(0),
    takenAt: integer("taken_at"),
    lat: real("lat"),
    lon: real("lon"),
    /** Tiny base64 JPEG used as placeholder while loading. */
    placeholder: text("placeholder"),
    sortOrder: integer("sort_order").notNull().default(0),
    /** Chosen by the app per upload; a retried upload returns the existing photo. */
    clientUuid: text("client_uuid").unique(),
    /** Photos an app sent together and the photo's place among them ([E24]). */
    batch: text("batch"),
    batchIndex: integer("batch_index"),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [
    index("photos_step_idx").on(t.stepId, t.sortOrder),
    index("photos_trip_idx").on(t.tripId),
  ],
);

export const comments = sqliteTable(
  "comments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    stepId: integer("step_id")
      .notNull()
      .references(() => steps.id, { onDelete: "cascade" }),
    /** Freely chosen name – comments don't need an account. */
    authorName: text("author_name").notNull(),
    body: text("body").notNull(),
    createdAt: integer("created_at").notNull().default(now),
    /** The signed-in author who wrote it, if any. */
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    /** The app reader who wrote it, if any. */
    viewerDeviceId: integer("viewer_device_id").references(() => viewerDevices.id, {
      onDelete: "set null",
    }),
    /**
     * The comment this one answers. Threads are one level deep. Deleting a
     * comment leaves its answers standing – they're someone else's words.
     */
    parentId: integer("parent_id").references((): AnySQLiteColumn => comments.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    index("comments_step_idx").on(t.stepId, t.createdAt),
    index("comments_parent_idx").on(t.parentId),
  ],
);

/** Device tokens of signed-in authors, used by the app (`Authorization: Bearer`). */
export const apiTokens = sqliteTable(
  "api_tokens",
  {
    /** SHA-256 of the token; the token itself is only shown once. */
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deviceName: text("device_name").notNull(),
    createdAt: integer("created_at").notNull().default(now),
    lastUsedAt: integer("last_used_at"),
  },
  (t) => [index("api_tokens_user_idx").on(t.userId)],
);

/**
 * Readers who redeemed a trip's share link in the app. No account – just a
 * name and a token that grants read access to this one trip ([D17]).
 */
export const viewerDevices = sqliteTable(
  "viewer_devices",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    /** The name the reader chose; also used for their comments. */
    name: text("name").notNull(),
    deviceName: text("device_name"),
    createdAt: integer("created_at").notNull().default(now),
    lastSeenAt: integer("last_seen_at"),
  },
  (t) => [index("viewer_devices_trip_idx").on(t.tripId)],
);

/** One-time codes handing an OIDC sign-in over to the app. */
export const authCodes = sqliteTable("auth_codes", {
  /** SHA-256 of the code. */
  id: text("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  /** PKCE challenge of the app (S256); the exchange needs the verifier. */
  codeChallenge: text("code_challenge").notNull(),
  deviceName: text("device_name").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

/**
 * Append-only change log, the basis of `GET /api/v1/changes` ([D16], O3).
 * `seq` is the cursor. Deleting a trip or step implies its children.
 */
export const changes = sqliteTable(
  "changes",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    tripId: integer("trip_id").notNull(),
    entity: text("entity", { enum: ["trip", "step", "photo", "comment"] }).notNull(),
    entityId: integer("entity_id").notNull(),
    op: text("op", { enum: ["upsert", "delete"] }).notNull(),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [index("changes_trip_idx").on(t.tripId, t.seq)],
);

/**
 * Who has seen which step, so authors see how often a step was read. One row
 * per step and reader: `viewer` is `device:<viewer_devices.id>` for a reader
 * device in the app, `web:<hash>` for a visitor of the share link (a random
 * cookie, hashed). Authors are never recorded. Not part of the change log:
 * a view isn't content, and the app would otherwise refetch the trip for
 * every reader that scrolls past a step.
 */
export const stepViews = sqliteTable(
  "step_views",
  {
    stepId: integer("step_id")
      .notNull()
      .references(() => steps.id, { onDelete: "cascade" }),
    viewer: text("viewer").notNull(),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.stepId, t.viewer] })],
);

/**
 * One reaction per step and person ([E23]). `reactor` is `user:<id>`,
 * `device:<viewer_devices.id>` or `web:<hash>`, the latter two as in
 * `step_views`. Not part of the change log, for the same reason.
 */
export const stepReactions = sqliteTable(
  "step_reactions",
  {
    stepId: integer("step_id")
      .notNull()
      .references(() => steps.id, { onDelete: "cascade" }),
    reactor: text("reactor").notNull(),
    reaction: text("reaction").$type<Reaction>().notNull(),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.stepId, t.reactor] })],
);

/**
 * An imported GPX file, thinned out. The file itself isn't kept, nor the
 * times of its points ([E22]).
 */
export const tripTracks = sqliteTable(
  "trip_tracks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    /** The file's name. */
    name: text("name").notNull(),
    /** Unix ms, null if the file has no times. Orders several tracks. */
    startedAt: integer("started_at"),
    endedAt: integer("ended_at"),
    lines: text("lines", { mode: "json" }).$type<Line[]>().notNull(),
    createdBy: integer("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull().default(now),
  },
  (t) => [index("trip_tracks_trip_idx").on(t.tripId)],
);

/** How the travellers got to a step from the one before; no row = not said. */
export const stepLegs = sqliteTable("step_legs", {
  stepId: integer("step_id")
    .primaryKey()
    .references(() => steps.id, { onDelete: "cascade" }),
  /** One per means of travel, e.g. by car to the airport, then by plane. */
  legs: text("legs", { mode: "json" }).$type<TravelLeg[]>().notNull(),
  /**
   * The roads for car, bike and foot, null where there is none. The key names
   * the way – mode and both places – so a moved step gets another one.
   */
  roads: text("roads", { mode: "json" }).$type<Record<string, Line | null>>().notNull().default({}),
});

export type TripTrack = typeof tripTracks.$inferSelect;
export type User = typeof users.$inferSelect;
export type ApiToken = typeof apiTokens.$inferSelect;
export type ViewerDevice = typeof viewerDevices.$inferSelect;
export type Change = typeof changes.$inferSelect;
export type Comment = typeof comments.$inferSelect;
export type Trip = typeof trips.$inferSelect;
export type Step = typeof steps.$inferSelect;
export type Photo = typeof photos.$inferSelect;

/** The Immich album a trip went to, per user – sending again updates it. */
export const immichAlbums = sqliteTable(
  "immich_albums",
  {
    tripId: integer("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    albumId: text("album_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.tripId, t.userId] })],
);
