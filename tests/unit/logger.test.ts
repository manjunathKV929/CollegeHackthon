import { describe, expect, it, vi } from "vitest";
import { logServerEvent } from "@/lib/observability/logger";

describe("logServerEvent", () => {
  it("redacts sensitive metadata keys before logging", () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    logServerEvent({
      level: "info",
      event: "auth.attempt",
      requestId: "req-11112222",
      metadata: {
        userId: "user-1",
        password: "plain-password",
        service_role_key: "secret-key",
        nested: {
          authorization: "Bearer abc",
        },
      },
    });

    expect(infoSpy).toHaveBeenCalledTimes(1);
    const logged = infoSpy.mock.calls[0]?.[0] as string;
    expect(logged).toContain("[REDACTED]");
    expect(logged).not.toContain("plain-password");
    expect(logged).not.toContain("secret-key");
    expect(logged).not.toContain("Bearer abc");

    infoSpy.mockRestore();
  });
});
