import { NextRequest } from "next/server";
import { ApiError, handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import {
  ALLOWED_UPLOAD_CATEGORIES,
  ALLOWED_UPLOAD_MIMES,
  buildTenantStoragePath,
  MAX_UPLOAD_BYTES,
  PRIVATE_BUCKET_NAME,
  verifyFileSignature,
  type AllowedUploadMime,
  type UploadCategory,
} from "@/lib/storage/validation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  assertCollegePermission,
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "storage.upload", WRITE_RATE_LIMIT);
    assertSupabaseReady();

    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const formData = await request.formData();
    const file = formData.get("file");
    const categoryRaw = formData.get("category");

    if (!(file instanceof File)) {
      throw new ApiError({
        code: "VALIDATION_ERROR",
        message: "A file upload is required.",
        status: 422,
      });
    }

    if (
      typeof categoryRaw !== "string" ||
      !(ALLOWED_UPLOAD_CATEGORIES as readonly string[]).includes(categoryRaw)
    ) {
      throw new ApiError({
        code: "VALIDATION_ERROR",
        message: "Invalid upload category.",
        status: 422,
      });
    }
    const category = categoryRaw as UploadCategory;

    if (category === "college-logos") {
      assertCollegePermission(tenant, "college.update", { scopeType: "college" });
    }

    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      throw new ApiError({
        code: "PAYLOAD_TOO_LARGE",
        message: `File size must be between 1 byte and ${MAX_UPLOAD_BYTES} bytes.`,
        status: 413,
      });
    }

    if (!(ALLOWED_UPLOAD_MIMES as readonly string[]).includes(file.type)) {
      throw new ApiError({
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "Only JPEG, PNG, WebP, and PDF files are allowed.",
        status: 415,
      });
    }
    const mimeType = file.type as AllowedUploadMime;

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!verifyFileSignature(bytes, mimeType)) {
      throw new ApiError({
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "File content signature does not match the declared media type.",
        status: 415,
      });
    }

    const objectPath = buildTenantStoragePath({
      collegeId: tenant.collegeId,
      category,
      userId: user.id,
      mimeType,
    });

    const { error: uploadError } = await supabase.storage
      .from(PRIVATE_BUCKET_NAME)
      .upload(objectPath, bytes, {
        contentType: mimeType,
        upsert: false,
      });

    if (uploadError) {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Unable to store uploaded file.",
        status: 500,
      });
    }

    return jsonSuccess(
      {
        path: objectPath,
        mimeType,
        sizeBytes: file.size,
      },
      { status: 201, requestId }
    );
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
