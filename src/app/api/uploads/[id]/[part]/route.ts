import { savePart } from "@/lib/partial-uploads";
import { handleWeb } from "@/lib/web-route";

/**
 * One part of a large file, as the raw body ([E25]). `/api/upload` puts them
 * together. Excluded from the proxy matcher like every upload.
 */
export async function PUT(request: Request, context: RouteContext<"/api/uploads/[id]/[part]">) {
  return handleWeb(async ({ user }) => {
    const { id, part } = await context.params;
    await savePart(user.id, id, Number(part), request);
    return new Response(null, { status: 204 });
  });
}
