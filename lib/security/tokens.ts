import "server-only";
import crypto from "node:crypto";

export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString("base64url");
}

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function hashInstitutionalIdentifier(collegeId: string, rawValue: string): string {
  const normalized = rawValue.trim().toLowerCase();
  return crypto.createHash("sha256").update(`${collegeId}:${normalized}`, "utf8").digest("hex");
}
