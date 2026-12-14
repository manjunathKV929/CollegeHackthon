import "server-only";
import crypto from "node:crypto";
import { z } from "zod";
import { ApiError } from "@/lib/http/errors";

const qrPayloadSchema = z
  .object({
    collegeId: z.string().uuid(),
    eventId: z.string().uuid(),
    registrationId: z.string().uuid(),
    codeHash: z.string().min(16).max(128),
    exp: z.number().int().positive(),
  })
  .strict();

export type QrTokenPayload = z.infer<typeof qrPayloadSchema>;

const DEFAULT_QR_TTL_SECONDS = 900; // 15 minutes

function resolveSigningKey(overrideSecret?: string): Buffer {
  const dedicatedSecret = overrideSecret ?? process.env.QR_SIGNING_SECRET;
  const rawSecret =
    process.env.NODE_ENV === "production"
      ? dedicatedSecret
      : (dedicatedSecret ?? process.env.SUPABASE_SERVICE_ROLE_KEY);

  if (!rawSecret || rawSecret.length < 16) {
    throw new Error("QR_SIGNING_SECRET is required and must be at least 16 characters.");
  }

  return crypto.createHmac("sha256", rawSecret).update("campusly:qr:v1").digest();
}

export function signEventQrToken(
  payload: Omit<QrTokenPayload, "exp">,
  options?: { ttlSeconds?: number; nowSeconds?: number; secret?: string }
): string {
  const nowSeconds = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttlSeconds = options?.ttlSeconds ?? DEFAULT_QR_TTL_SECONDS;
  const fullPayload: QrTokenPayload = {
    ...payload,
    exp: nowSeconds + ttlSeconds,
  };

  const encoded = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const key = resolveSigningKey(options?.secret);
  const sig = crypto.createHmac("sha256", key).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyEventQrToken(
  token: string,
  expected: { collegeId: string; eventId: string },
  options?: { nowSeconds?: number; secret?: string }
): QrTokenPayload {
  const parts = token.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new ApiError({
      code: "VALIDATION_ERROR",
      message: "Invalid QR check-in token format.",
      status: 422,
    });
  }

  const [encoded, providedSig] = parts;
  const key = resolveSigningKey(options?.secret);
  const expectedSig = crypto.createHmac("sha256", key).update(encoded).digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "QR check-in token signature is invalid.",
      status: 403,
    });
  }

  let parsedPayload: QrTokenPayload;
  try {
    const json = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as unknown;
    parsedPayload = qrPayloadSchema.parse(json);
  } catch {
    throw new ApiError({
      code: "VALIDATION_ERROR",
      message: "QR check-in token payload is malformed.",
      status: 422,
    });
  }

  const nowSeconds = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (parsedPayload.exp <= nowSeconds) {
    throw new ApiError({
      code: "CONFLICT",
      message: "QR check-in token has expired. Refresh your ticket and try again.",
      status: 409,
    });
  }

  if (
    parsedPayload.collegeId !== expected.collegeId ||
    parsedPayload.eventId !== expected.eventId
  ) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "QR token does not match this event or institution.",
      status: 403,
    });
  }

  return parsedPayload;
}
