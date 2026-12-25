import { handle, idParam, json, problem } from "@/lib/api/http";
import { requireAuthor } from "@/lib/api/principal";
import { photoDto, stepDto } from "@/lib/api/serialize";
import { negotiateLocale } from "@/lib/i18n/locales";
import { withMultipart } from "@/lib/multipart";
import { withFormFile } from "@/lib/partial-uploads";
import { addMediaToStep, fromUpload, uploadLimitFor } from "@/lib/services/media";
import { getStep } from "@/lib/trips";

/**
 * Uploads one photo or video to a step (multipart: `file`, for videos
 * `poster` and `durationMs`, optionally `clientUuid` and `caption`). One
 * file per request suits background uploads, and a retry with the same
 * `clientUuid` returns the photo stored the first time. A large file may have
 * come in parts before ([E25]); then `uploadId` stands in for `file`. `batch`
 * and `batchIndex` keep photos in order that arrive in any ([E24]).
 *
 * Must stay excluded from the proxy matcher (src/proxy.ts) – otherwise Next
 * caps the body at 10 MB.
 */
export async function POST(request: Request, context: RouteContext<"/api/v1/steps/[id]/media">) {
  return handle(async () => {
    const principal = await requireAuthor(request);
    const stepId = idParam((await context.params).id, "step_not_found");

    return withMultipart(request, uploadLimitFor, (form) => withFormFile(form, "file", principal.user.id, async (file) => {
      if (!file) return problem("no_file");

      // The app's URLSession sends the app language as Accept-Language.
      const language = negotiateLocale(request.headers.get("accept-language"));
      const result = await addMediaToStep(stepId, [
        {
          ...fromUpload(file, {
            poster: form.file("poster"),
            durationMs: Number(form.fields.get("durationMs")),
          }),
          clientUuid: form.fields.get("clientUuid") || form.fields.get("uploadId") || null,
          caption: form.fields.get("caption") ?? null,
          batch: batchOf(form.fields),
        },
      ], language);

      const failure = result.failed[0];
      if (failure) return problem(failure.code);
      return json(
        { photo: photoDto(result.photos[0]), step: stepDto((await getStep(stepId))!, principal) },
        201,
      );
    }));
  });
}

/** Only a matter of order, so nonsense is ignored instead of refused. */
function batchOf(fields: Map<string, string>) {
  const id = fields.get("batch");
  const index = Number(fields.get("batchIndex") || NaN);
  return id && id.length <= 100 && Number.isSafeInteger(index) ? { id, index } : null;
}
