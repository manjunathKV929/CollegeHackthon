import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/v1/health/route";

describe("GET /api/v1/health", () => {
  it("returns ok health envelope without leaking secrets or tenant data", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const req = new NextRequest("http://localhost:3000/api/v1/health", {
      headers: { "x-request-id": "health_check_01" },
    });

    const response = await GET(req);
    const body = (await response.json()) as {
      data: { status: string; service: string; timestamp: string };
      meta: { requestId: string };
    };

    expect(response.status).toBe(200);
    expect(body.data.status).toBe("ok");
    expect(body.data.service).toBe("campusly");
    expect(body.meta.requestId).toBe("health_check_01");
    expect(Object.keys(body.data)).toEqual(["status", "service", "timestamp"]);

    infoSpy.mockRestore();
  });
});
