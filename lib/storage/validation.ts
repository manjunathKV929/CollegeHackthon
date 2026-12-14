import { z } from "zod";

export const PRIVATE_BUCKET_NAME = "campus-private";
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MiB
export const SIGNED_URL_EXPIRES_SECONDS = 120; // 2 minutes short-lived URL

export const ALLOWED_UPLOAD_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

export type AllowedUploadMime = (typeof ALLOWED_UPLOAD_MIMES)[number];

export const ALLOWED_UPLOAD_CATEGORIES = ["avatars", "college-logos", "attachments"] as const;
export type UploadCategory = (typeof ALLOWED_UPLOAD_CATEGORIES)[number];

const MIME_TO_EXTENSION: Record<AllowedUploadMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export const uploadRequestSchema = z
  .object({
    category: z.enum(ALLOWED_UPLOAD_CATEGORIES),
    mimeType: z.enum(ALLOWED_UPLOAD_MIMES),
    sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  })
  .strict();

/**
 * Verifies leading file magic bytes match the declared MIME type.
 * Prevents disguised HTML, SVG, or script uploads (Threat T08).
 */
export function verifyFileSignature(bytes: Uint8Array, mimeType: AllowedUploadMime): boolean {
  if (mimeType === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mimeType === "image/webp") {
    // RIFF....WEBP
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  if (mimeType === "application/pdf") {
    // %PDF-
    return (
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    );
  }
  return false;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Builds a randomized, tenant-scoped storage object key.
 * User-supplied filenames are never used in storage paths.
 */
export function buildTenantStoragePath(params: {
  collegeId: string;
  category: UploadCategory;
  userId: string;
  mimeType: AllowedUploadMime;
}): string {
  if (!UUID_REGEX.test(params.collegeId) || !UUID_REGEX.test(params.userId)) {
    throw new Error("Invalid tenant or user identifier for storage path.");
  }

  const ext = MIME_TO_EXTENSION[params.mimeType];
  const randomName = crypto.randomUUID();
  return `${params.collegeId}/${params.category}/${params.userId}/${randomName}.${ext}`;
}

export function extractCollegeIdFromStoragePath(objectPath: string): string | null {
  if (!objectPath || objectPath.includes("..") || objectPath.startsWith("/")) {
    return null;
  }
  const firstSegment = objectPath.split("/")[0];
  if (!firstSegment || !UUID_REGEX.test(firstSegment)) {
    return null;
  }
  return firstSegment;
}

export interface ParsedTenantStoragePath {
  collegeId: string;
  category: UploadCategory;
  ownerUserId: string;
  objectName: string;
}

export function parseTenantStoragePath(objectPath: string): ParsedTenantStoragePath | null {
  if (!objectPath || objectPath.includes("..") || objectPath.startsWith("/")) {
    return null;
  }
  const segments = objectPath.split("/");
  if (segments.length !== 4) {
    return null;
  }
  const [collegeId, categoryRaw, ownerUserId, objectName] = segments;
  if (
    !collegeId ||
    !UUID_REGEX.test(collegeId) ||
    !categoryRaw ||
    !(ALLOWED_UPLOAD_CATEGORIES as readonly string[]).includes(categoryRaw) ||
    !ownerUserId ||
    !UUID_REGEX.test(ownerUserId) ||
    !objectName ||
    !/^[0-9a-f-]+\.(jpg|png|webp|pdf)$/i.test(objectName)
  ) {
    return null;
  }

  return {
    collegeId,
    category: categoryRaw as UploadCategory,
    ownerUserId,
    objectName,
  };
}
