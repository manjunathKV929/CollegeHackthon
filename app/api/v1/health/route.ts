import { NextRequest } from "next/server";
import { jsonSuccess } from "@/lib/http/response";
import { logServerEvent } from "@/lib/observability/logger";
import { resolveRequestId } from "@/lib/observability/request-id";

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  logServerEvent({
    level: "info",
    event: "health.check",
    requestId,
  });

  return jsonSuccess(
    {
      status: "ok",
      service: "campusly",
      timestamp: new Date().toISOString(),
    },
    { requestId }
  );
}
