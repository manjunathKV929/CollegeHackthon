import { NextResponse } from "next/server";
import type { ZodError } from "zod";

export type ApiErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export interface ApiSuccessEnvelope<T> {
  data: T;
  meta: {
    requestId: string;
  };
}

export interface ApiErrorEnvelope {
  error: {
    code: ApiErrorCode;
    message: string;
    fields?: Record<string, string[]>;
    requestId: string;
  };
}

export function jsonSuccess<T>(
  data: T,
  options: { status?: number; requestId: string; headers?: HeadersInit }
): NextResponse<ApiSuccessEnvelope<T>> {
  const headers = new Headers(options.headers);
  headers.set("x-request-id", options.requestId);

  return NextResponse.json(
    {
      data,
      meta: {
        requestId: options.requestId,
      },
    },
    {
      status: options.status ?? 200,
      headers,
    }
  );
}

export function jsonError(options: {
  code: ApiErrorCode;
  message: string;
  status: number;
  fields?: Record<string, string[]>;
  requestId: string;
  headers?: HeadersInit;
}): NextResponse<ApiErrorEnvelope> {
  const headers = new Headers(options.headers);
  headers.set("x-request-id", options.requestId);

  return NextResponse.json(
    {
      error: {
        code: options.code,
        message: options.message,
        ...(options.fields && Object.keys(options.fields).length > 0
          ? { fields: options.fields }
          : {}),
        requestId: options.requestId,
      },
    },
    {
      status: options.status,
      headers,
    }
  );
}

export function formatZodFields(error: ZodError): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
    const existing = fields[key] ?? [];
    existing.push(issue.message);
    fields[key] = existing;
  }
  return fields;
}
