import { describe, expect, it } from "vitest";
import { z } from "zod";
import { formatZodFields, jsonError, jsonSuccess } from "@/lib/http/response";

describe("HTTP envelope helpers", () => {
  it("builds standard success envelope with requestId header", async () => {
    const response = jsonSuccess({ ok: true }, { requestId: "req-12345678" });
    const body = (await response.json()) as { data: { ok: boolean }; meta: { requestId: string } };

    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBe("req-12345678");
    expect(body).toEqual({
      data: { ok: true },
      meta: { requestId: "req-12345678" },
    });
  });

  it("builds standard error envelope with field errors", async () => {
    const schema = z.object({
      title: z.string().min(3),
    });
    const parsed = schema.safeParse({ title: "ab" });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const fields = formatZodFields(parsed.error);
    const response = jsonError({
      code: "VALIDATION_ERROR",
      message: "Please review the submitted information.",
      status: 422,
      fields,
      requestId: "req-87654321",
    });

    const body = (await response.json()) as {
      error: {
        code: string;
        message: string;
        fields?: Record<string, string[]>;
        requestId: string;
      };
    };

    expect(response.status).toBe(422);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.requestId).toBe("req-87654321");
    expect(body.error.fields?.title?.length).toBeGreaterThan(0);
  });
});
