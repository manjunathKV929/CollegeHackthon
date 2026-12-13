import { NextRequest } from "next/server";
import { ApiError, handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import {
  extractCollegeIdFromStoragePath,
  PRIVATE_BUCKET_NAME,
  SIGNED_URL_EXPIRES_SECONDS,
} from "@/lib/storage/validation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSupabaseReady();

    const objectPath = request.nextUrl.searchParams.get("path");
    if (!objectPath) {
      throw new ApiError({
        code: "VALIDATION_ERROR",
        message: "File path query parameter is required.",
        status: 422,
      });
    }

    const pathCollegeId = extractCollegeIdFromStoragePath(objectPath);
    if (!pathCollegeId) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "Invalid storage path.",
        status: 403,
      });
    }

    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    if (pathCollegeId !== tenant.collegeId) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "Cross-tenant storage access is denied.",
        status: 403,
      });
    }

    const { data, error } = await supabase.storage
      .from(PRIVATE_BUCKET_NAME)
      .createSignedUrl(objectPath, SIGNED_URL_EXPIRES_SECONDS);

    if (error || !data?.signedUrl) {
      throw new ApiError({
        code: "NOT_FOUND",
        message: "Requested file was not found.",
        status: 404,
      });
    }

    return jsonSuccess(
      {
        signedUrl: data.signedUrl,
        expiresInSeconds: SIGNED_URL_EXPIRES_SECONDS,
      },
      { requestId }
    );
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
