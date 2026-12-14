import { NextRequest } from "next/server";
import { ApiError, handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimitAsync } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { READ_RATE_LIMIT } from "@/lib/security/rate-limit";
import {
  parseTenantStoragePath,
  PRIVATE_BUCKET_NAME,
  SIGNED_URL_EXPIRES_SECONDS,
} from "@/lib/storage/validation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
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

    const parsedPath = parseTenantStoragePath(objectPath);
    if (!parsedPath) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "Invalid storage path.",
        status: 403,
      });
    }

    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    await enforceRateLimitAsync(request, "storage.signed_url", READ_RATE_LIMIT, user.id);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    if (parsedPath.collegeId !== tenant.collegeId) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "Cross-tenant storage access is denied.",
        status: 403,
      });
    }

    if (parsedPath.ownerUserId !== tenant.userId) {
      if (parsedPath.category === "avatars") {
        const { data: blocks } = await supabase
          .from("blocks")
          .select("id")
          .eq("college_id", tenant.collegeId)
          .or(
            `and(blocker_id.eq.${tenant.userId},blocked_id.eq.${parsedPath.ownerUserId}),and(blocker_id.eq.${parsedPath.ownerUserId},blocked_id.eq.${tenant.userId})`
          )
          .limit(1);
        if ((blocks ?? []).length > 0) {
          throw new ApiError({
            code: "FORBIDDEN",
            message: "Storage access denied.",
            status: 403,
          });
        }
      } else if (parsedPath.category === "attachments") {
        const isModerator = hasGrantedPermission({
          membershipStatus: tenant.membershipStatus,
          collegeStatus: tenant.collegeStatus,
          grants: tenant.grants,
          permission: "social.moderate",
          targetScope: { scopeType: "college" },
        });
        if (!isModerator) {
          const { data: linkedMedia } = await supabase
            .from("post_media")
            .select("id")
            .eq("college_id", tenant.collegeId)
            .eq("object_path", objectPath)
            .limit(1)
            .maybeSingle();

          if (!linkedMedia) {
            throw new ApiError({
              code: "FORBIDDEN",
              message: "Attachment access denied or not attached to a visible post.",
              status: 403,
            });
          }
        }
      }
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
