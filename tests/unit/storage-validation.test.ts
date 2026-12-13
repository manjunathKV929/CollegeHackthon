import { describe, expect, it } from "vitest";
import {
  buildTenantStoragePath,
  extractCollegeIdFromStoragePath,
  MAX_UPLOAD_BYTES,
  uploadRequestSchema,
  verifyFileSignature,
} from "@/lib/storage/validation";

describe("Storage upload validation & tenant path isolation", () => {
  it("accepts valid PNG/JPEG/WebP/PDF magic bytes and rejects spoofed HTML/SVG", () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const webpBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e]);
    const fakeSvgDisguisedAsPng = new TextEncoder().encode("<svg onload=alert(1)>");

    expect(verifyFileSignature(pngBytes, "image/png")).toBe(true);
    expect(verifyFileSignature(jpegBytes, "image/jpeg")).toBe(true);
    expect(verifyFileSignature(webpBytes, "image/webp")).toBe(true);
    expect(verifyFileSignature(pdfBytes, "application/pdf")).toBe(true);
    expect(verifyFileSignature(fakeSvgDisguisedAsPng, "image/png")).toBe(false);
    expect(verifyFileSignature(fakeSvgDisguisedAsPng, "image/jpeg")).toBe(false);
  });

  it("rejects SVG mime types and oversized payloads", () => {
    expect(
      uploadRequestSchema.safeParse({
        category: "avatars",
        mimeType: "image/svg+xml",
        sizeBytes: 1024,
      }).success
    ).toBe(false);

    expect(
      uploadRequestSchema.safeParse({
        category: "avatars",
        mimeType: "image/png",
        sizeBytes: MAX_UPLOAD_BYTES + 1,
      }).success
    ).toBe(false);
  });

  it("builds randomized tenant-scoped paths and rejects traversal", () => {
    const path = buildTenantStoragePath({
      collegeId: "11111111-1111-4111-8111-111111111111",
      category: "avatars",
      userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      mimeType: "image/png",
    });

    expect(path).toMatch(
      /^11111111-1111-4111-8111-111111111111\/avatars\/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\/[0-9a-f-]+\.png$/
    );
    expect(extractCollegeIdFromStoragePath(path)).toBe("11111111-1111-4111-8111-111111111111");
    expect(
      extractCollegeIdFromStoragePath("../22222222-2222-4222-8222-222222222222/avatars/test.png")
    ).toBeNull();
    expect(extractCollegeIdFromStoragePath("not-a-uuid/avatars/test.png")).toBeNull();
  });
});
