import { ZodError } from "zod";
import { formatZodFields, jsonError, type ApiErrorCode } from "@/lib/http/response";
import { logServerEvent } from "@/lib/observability/logger";

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly fields?: Record<string, string[]>;
  readonly headers?: HeadersInit;

  constructor(options: {
    code: ApiErrorCode;
    message: string;
    status: number;
    fields?: Record<string, string[]>;
    headers?: HeadersInit;
  }) {
    super(options.message);
    this.name = "ApiError";
    this.code = options.code;
    this.status = options.status;
    this.fields = options.fields;
    this.headers = options.headers;
  }
}

export function handleRouteError(error: unknown, requestId: string) {
  if (error instanceof ApiError) {
    return jsonError({
      code: error.code,
      message: error.message,
      status: error.status,
      fields: error.fields,
      requestId,
      headers: error.headers,
    });
  }

  if (error instanceof ZodError) {
    return jsonError({
      code: "VALIDATION_ERROR",
      message: "Please review the submitted information.",
      status: 422,
      fields: formatZodFields(error),
      requestId,
    });
  }

  logServerEvent({
    level: "error",
    event: "api.unhandled_error",
    requestId,
    metadata: {
      name: error instanceof Error ? error.name : "UnknownError",
      message: error instanceof Error ? error.message : String(error),
    },
  });

  return jsonError({
    code: "INTERNAL_ERROR",
    message: "An unexpected server error occurred.",
    status: 500,
    requestId,
  });
}
