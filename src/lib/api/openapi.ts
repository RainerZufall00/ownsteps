import "server-only";

import { z } from "zod";
import { createDocument, type ZodOpenApiOperationObject } from "zod-openapi";
import packageJson from "../../../package.json";
import {
  authorTokenSchema,
  changeFeedSchema,
  commentCreateSchema,
  commentSchema,
  coverUploadSchema,
  immichConnectSchema,
  immichConnectionSchema,
  immichStatusSchema,
  infoSchema,
  mePatchSchema,
  meSchema,
  mediaUploadSchema,
  oidcExchangeSchema,
  photoPatchSchema,
  photoSchema,
  problemSchema,
  legsSchema,
  photoOrderSchema,
  reactionSchema,
  recapSchema,
  redeemSchema,
  routeSchema,
  stepCreateSchema,
  stepPatchSchema,
  stepSchema,
  stepViewsSchema,
  tokenRequestSchema,
  trackSchema,
  trackUploadSchema,
  tripCreateSchema,
  tripDetailSchema,
  tripListSchema,
  tripPatchSchema,
  tripReactionsSchema,
  tripSchema,
  uploadStatusSchema,
  userSchema,
  viewerListSchema,
  viewerTokenSchema,
} from "./schemas";

/**
 * The OpenAPI description of `/api/v1`, served at `/api/v1/openapi.json`.
 * The iOS app generates its client from it (swift-openapi-generator), so a
 * route that isn't listed here doesn't exist for the app.
 */

const secured = [{ bearer: [] }];

const problems = {
  default: {
    description: "Error (RFC 9457 problem details, `code` is stable)",
    content: { "application/problem+json": { schema: problemSchema } },
  },
} as const;

function jsonBody(schema: z.ZodType) {
  return { required: true, content: { "application/json": { schema } } };
}

function multipartBody(schema: z.ZodType) {
  return { required: true, content: { "multipart/form-data": { schema } } };
}

function ok(schema: z.ZodType, description = "OK") {
  return { description, content: { "application/json": { schema } } };
}

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/**
 * zod-openapi writes a nullable field with a format (dates, bounded numbers)
 * as `anyOf: [{ type: "string", format }, { type: "null" }]`. Code generators
 * like swift-openapi-generator drop such fields entirely; the equivalent
 * `type: ["string", "null"]` works everywhere.
 */
function simplifyNullables(node: JsonValue): JsonValue {
  if (Array.isArray(node)) return node.map(simplifyNullables);
  if (node === null || typeof node !== "object") return node;

  const result: { [key: string]: JsonValue } = {};
  for (const [key, value] of Object.entries(node)) result[key] = simplifyNullables(value);

  const variants = result.anyOf;
  if (Array.isArray(variants) && variants.length === 2) {
    const nullIndex = variants.findIndex(
      (v) => v !== null && typeof v === "object" && !Array.isArray(v) && v.type === "null",
    );
    const other = variants[1 - nullIndex];
    if (
      nullIndex !== -1 &&
      other !== null &&
      typeof other === "object" &&
      !Array.isArray(other) &&
      typeof other.type === "string"
    ) {
      const { anyOf: _anyOf, ...rest } = result;
      return { ...other, ...rest, type: [other.type, "null"] };
    }
  }
  return result;
}

const noContent = { description: "No content" };

function op(operation: ZodOpenApiOperationObject): ZodOpenApiOperationObject {
  return { ...operation, responses: { ...operation.responses, ...problems } };
}

const idPath = (name: string) => z.object({ [name]: z.string() });

export function buildOpenApiDocument() {
  const document = createDocument({
    openapi: "3.1.0",
    info: {
      title: "OwnSteps API",
      version: packageJson.version,
      description:
        "API for the OwnSteps apps. Authors authenticate with a device token (`osa_…`), " +
        "readers with a viewer token (`osv_…`) for one trip. Only additive changes happen " +
        "within v1.",
    },
    components: {
      securitySchemes: {
        bearer: { type: "http", scheme: "bearer" },
      },
    },
    paths: {
      "/api/v1/info": {
        get: op({
          operationId: "getInfo",
          summary: "Server info, sign-in methods and features",
          responses: { "200": ok(infoSchema) },
        }),
      },
      "/api/v1/auth/token": {
        post: op({
          operationId: "createToken",
          summary: "Sign in with email and password",
          requestBody: jsonBody(tokenRequestSchema),
          responses: { "201": ok(authorTokenSchema, "Created") },
        }),
        delete: op({
          operationId: "revokeToken",
          summary: "Sign this device out",
          security: secured,
          responses: { "204": noContent },
        }),
      },
      "/api/v1/auth/oidc/start": {
        get: op({
          operationId: "startOidc",
          summary: "Start OIDC sign-in in a web authentication session",
          description:
            "Redirects to the identity provider. Ends at `ownsteps://auth?code=…&state=…` " +
            "(or `?error=…&state=…`).",
          requestParams: {
            query: z.object({
              code_challenge: z.string().meta({ description: "PKCE S256 challenge of the app" }),
              state: z.string().meta({ description: "Returned unchanged to the app" }),
              device_name: z.string().optional(),
            }),
          },
          responses: { "302": { description: "Redirect to the identity provider" } },
        }),
      },
      "/api/v1/auth/oidc/exchange": {
        post: op({
          operationId: "exchangeOidcCode",
          summary: "Trade the one-time code for a device token",
          requestBody: jsonBody(oidcExchangeSchema),
          responses: { "201": ok(authorTokenSchema, "Created") },
        }),
      },
      "/api/v1/me": {
        get: op({
          operationId: "getMe",
          summary: "Who the token belongs to",
          security: secured,
          responses: { "200": ok(meSchema) },
        }),
        patch: op({
          operationId: "updateMe",
          summary: "Change the author's name, also on their comments (authors)",
          security: secured,
          requestBody: jsonBody(mePatchSchema),
          responses: { "200": ok(userSchema) },
        }),
      },
      "/api/v1/me/immich": {
        get: op({
          operationId: "getImmichConnection",
          summary: "The author's Immich connection, checked against Immich (authors)",
          security: secured,
          responses: { "200": ok(immichConnectionSchema) },
        }),
        put: op({
          operationId: "connectImmich",
          summary: "Connect Immich: address and API key, checked before they're stored (authors)",
          security: secured,
          requestBody: jsonBody(immichConnectSchema),
          responses: { "200": ok(immichConnectionSchema) },
        }),
        delete: op({
          operationId: "disconnectImmich",
          summary: "Forget the Immich connection (authors)",
          security: secured,
          responses: { "204": noContent },
        }),
      },
      "/api/v1/trips": {
        get: op({
          operationId: "listTrips",
          summary: "Trips visible to the token",
          security: secured,
          responses: { "200": ok(tripListSchema) },
        }),
        post: op({
          operationId: "createTrip",
          summary: "Create a trip (authors)",
          security: secured,
          requestBody: jsonBody(tripCreateSchema),
          responses: { "201": ok(tripSchema, "Created") },
        }),
      },
      "/api/v1/trips/{tripId}": {
        get: op({
          operationId: "getTrip",
          summary: "A trip with its published steps, photos and comments",
          security: secured,
          requestParams: { path: idPath("tripId") },
          responses: { "200": ok(tripDetailSchema) },
        }),
        patch: op({
          operationId: "updateTrip",
          summary: "Change title, dates, summary or sharing (authors)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          requestBody: jsonBody(tripPatchSchema),
          responses: { "200": ok(tripSchema) },
        }),
        delete: op({
          operationId: "deleteTrip",
          summary: "Delete the trip with all its steps, photos and comments (authors)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          responses: { "204": noContent },
        }),
      },
      "/api/v1/trips/{tripId}/cover": {
        post: op({
          operationId: "uploadCover",
          summary: "Upload the trip's cover image (authors)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          requestBody: multipartBody(coverUploadSchema),
          responses: { "201": ok(photoSchema, "Created") },
        }),
      },
      "/api/v1/trips/{tripId}/steps": {
        post: op({
          operationId: "createStep",
          summary: "Create a step, idempotent via clientUuid (authors)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          requestBody: jsonBody(stepCreateSchema),
          responses: {
            "200": ok(stepSchema, "Already created earlier"),
            "201": ok(stepSchema, "Created"),
          },
        }),
      },
      "/api/v1/trips/{tripId}/route": {
        get: op({
          operationId: "getRoute",
          summary: "The way between the steps, ready to draw (feature `route`)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          responses: { "200": ok(routeSchema) },
        }),
      },
      "/api/v1/trips/{tripId}/tracks": {
        post: op({
          operationId: "uploadTrack",
          summary: "Import a GPX file (authors)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          requestBody: multipartBody(trackUploadSchema),
          responses: { "201": ok(trackSchema, "Created") },
        }),
      },
      "/api/v1/steps/{stepId}/legs": {
        put: op({
          operationId: "setLegs",
          summary: "How the travellers got to a step from the one before (authors)",
          security: secured,
          requestParams: { path: idPath("stepId") },
          requestBody: jsonBody(legsSchema),
          responses: { "204": noContent },
        }),
      },
      "/api/v1/steps/{stepId}/photo-order": {
        put: op({
          operationId: "sortPhotos",
          summary: "Put a step's photos into another order (authors)",
          security: secured,
          requestParams: { path: idPath("stepId") },
          requestBody: jsonBody(photoOrderSchema),
          responses: { "204": noContent },
        }),
      },
      "/api/v1/tracks/{trackId}": {
        delete: op({
          operationId: "deleteTrack",
          summary: "Delete an imported track (authors)",
          security: secured,
          requestParams: { path: idPath("trackId") },
          responses: { "204": noContent },
        }),
      },
      "/api/v1/trips/{tripId}/viewers": {
        get: op({
          operationId: "listViewers",
          summary: "Readers following the trip in the app (authors)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          responses: { "200": ok(viewerListSchema) },
        }),
        delete: op({
          operationId: "removeAllViewers",
          summary: "Remove every reader's device (authors)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          responses: { "204": noContent },
        }),
      },
      "/api/v1/trips/{tripId}/views": {
        post: op({
          operationId: "recordViews",
          summary:
            "Report steps the reader has seen; counted once per device and step. Authors' views are not recorded.",
          security: secured,
          requestParams: { path: idPath("tripId") },
          requestBody: jsonBody(stepViewsSchema),
          responses: { "204": noContent },
        }),
      },
      "/api/v1/trips/{tripId}/reactions": {
        get: op({
          operationId: "getReactions",
          summary: "The reactions to the trip's steps (feature `reactions`)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          responses: { "200": ok(tripReactionsSchema) },
        }),
      },
      "/api/v1/trips/{tripId}/recap": {
        get: op({
          operationId: "getRecap",
          summary: "The trip in numbers (feature `recap`)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          responses: { "200": ok(recapSchema) },
        }),
      },
      "/api/v1/steps/{stepId}/reaction": {
        put: op({
          operationId: "react",
          summary: "React to a step; replaces the caller's earlier reaction",
          security: secured,
          requestParams: { path: idPath("stepId") },
          requestBody: jsonBody(reactionSchema),
          responses: { "204": noContent },
        }),
        delete: op({
          operationId: "removeReaction",
          summary: "Take back the caller's reaction to a step",
          security: secured,
          requestParams: { path: idPath("stepId") },
          responses: { "204": noContent },
        }),
      },
      "/api/v1/trips/{tripId}/export": {
        get: op({
          operationId: "exportAlbum",
          summary:
            "The trip as an offline album: a ZIP with index.html, the photos, videos, texts and a map (authors)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          responses: {
            "200": {
              description: "ZIP archive",
              content: { "application/zip": { schema: z.string().meta({ format: "binary" }) } },
            },
          },
        }),
      },
      "/api/v1/trips/{tripId}/immich": {
        get: op({
          operationId: "immichStatus",
          summary: "Progress of sending the trip to the author's Immich (authors)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          responses: { "200": ok(immichStatusSchema) },
        }),
        post: op({
          operationId: "startImmichExport",
          summary:
            "Send the trip to the author's Immich as an album; runs in the background (authors)",
          security: secured,
          requestParams: { path: idPath("tripId") },
          responses: { "202": ok(immichStatusSchema, "Started") },
        }),
      },
      "/api/v1/steps/{stepId}": {
        patch: op({
          operationId: "updateStep",
          summary: "Edit a step (authors)",
          security: secured,
          requestParams: { path: idPath("stepId") },
          requestBody: jsonBody(stepPatchSchema),
          responses: { "200": ok(stepSchema) },
        }),
        delete: op({
          operationId: "deleteStep",
          summary: "Delete a step with its photos (authors)",
          security: secured,
          requestParams: { path: idPath("stepId") },
          responses: { "204": noContent },
        }),
      },
      "/api/v1/steps/{stepId}/media": {
        post: op({
          operationId: "uploadMedia",
          summary: "Upload one photo or video, idempotent via clientUuid (authors)",
          security: secured,
          requestParams: { path: idPath("stepId") },
          requestBody: multipartBody(mediaUploadSchema),
          responses: {
            "201": ok(z.object({ photo: photoSchema, step: stepSchema }), "Created"),
          },
        }),
      },
      "/api/v1/uploads/{uploadId}": {
        get: op({
          operationId: "getUploadStatus",
          summary: "Which parts of a large file have arrived (authors)",
          security: secured,
          requestParams: { path: z.object({ uploadId: z.string() }) },
          responses: { "200": ok(uploadStatusSchema) },
        }),
      },
      "/api/v1/uploads/{uploadId}/{part}": {
        put: op({
          operationId: "uploadPart",
          summary: "One part of a large file; `uploadMedia` with its `uploadId` finishes it (authors)",
          security: secured,
          requestParams: { path: z.object({ uploadId: z.string(), part: z.string() }) },
          requestBody: {
            required: true,
            content: { "application/octet-stream": { schema: z.string().meta({ format: "binary" }) } },
          },
          responses: { "204": noContent },
        }),
      },
      "/api/v1/steps/{stepId}/comments": {
        post: op({
          operationId: "createComment",
          summary: "Comment on a step",
          security: secured,
          requestParams: { path: idPath("stepId") },
          requestBody: jsonBody(commentCreateSchema),
          responses: { "201": ok(commentSchema, "Created") },
        }),
      },
      "/api/v1/photos/{photoId}": {
        patch: op({
          operationId: "updatePhoto",
          summary: "Change the caption (authors)",
          security: secured,
          requestParams: { path: idPath("photoId") },
          requestBody: jsonBody(photoPatchSchema),
          responses: { "200": ok(photoSchema) },
        }),
        delete: op({
          operationId: "deletePhoto",
          summary: "Delete a photo or video (authors)",
          security: secured,
          requestParams: { path: idPath("photoId") },
          responses: { "204": noContent },
        }),
      },
      "/api/v1/photos/{photoId}/{variant}": {
        get: op({
          operationId: "getPhotoFile",
          summary: "The image (WebP) or video file",
          security: secured,
          requestParams: {
            path: z.object({
              photoId: z.string(),
              variant: z.enum(["thumb", "medium", "large", "video"]),
            }),
          },
          responses: {
            "200": {
              description: "The file; videos support range requests",
              content: {
                "image/webp": { schema: z.string().meta({ format: "binary" }) },
                "video/*": { schema: z.string().meta({ format: "binary" }) },
              },
            },
          },
        }),
      },
      "/api/v1/comments/{commentId}": {
        delete: op({
          operationId: "deleteComment",
          summary: "Delete a comment (authors)",
          security: secured,
          requestParams: { path: idPath("commentId") },
          responses: { "204": noContent },
        }),
      },
      "/api/v1/viewers/redeem": {
        post: op({
          operationId: "redeemShareLink",
          summary: "Follow a trip as a reader via its share link",
          requestBody: jsonBody(redeemSchema),
          responses: { "201": ok(viewerTokenSchema, "Created") },
        }),
      },
      "/api/v1/viewers/me": {
        delete: op({
          operationId: "unfollowTrip",
          summary: "Stop following (viewer token)",
          security: secured,
          responses: { "204": noContent },
        }),
      },
      "/api/v1/viewers/{viewerId}": {
        delete: op({
          operationId: "removeViewer",
          summary: "Remove a reader's device (authors)",
          security: secured,
          requestParams: { path: idPath("viewerId") },
          responses: { "204": noContent },
        }),
      },
      "/api/v1/changes": {
        get: op({
          operationId: "getChanges",
          summary: "Changes since a cursor, for background refresh",
          security: secured,
          requestParams: {
            query: z.object({
              since: z.string().optional().meta({
                description: "Cursor from an earlier call; omit to get the current cursor",
              }),
            }),
          },
          responses: { "200": ok(changeFeedSchema) },
        }),
      },
    },
  });
  return simplifyNullables(document as unknown as JsonValue);
}
