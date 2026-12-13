import { describe, expect, it } from "vitest";
import { resolveRequestId } from "@/lib/observability/request-id";

describe("resolveRequestId", () => {
  it("accepts a safe alphanumeric request id header", () => {
    expect(resolveRequestId("req_abc-1234")).toBe("req_abc-1234");
  });

  it("generates a fresh UUID when header is missing or unsafe", () => {
    const fromMissing = resolveRequestId(null);
    const fromUnsafe = resolveRequestId("bad header/with spaces\n");

    expect(fromMissing).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    expect(fromUnsafe).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  });
});
