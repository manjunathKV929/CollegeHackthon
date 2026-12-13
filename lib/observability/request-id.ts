const SAFE_REQUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

/**
 * Resolves a safe opaque request correlation ID.
 * Only accepts an incoming header value if it matches strict safe characters;
 * otherwise generates a fresh UUID.
 */
export function resolveRequestId(incomingHeader?: string | null): string {
  if (incomingHeader && SAFE_REQUEST_ID_PATTERN.test(incomingHeader)) {
    return incomingHeader;
  }
  return crypto.randomUUID();
}
