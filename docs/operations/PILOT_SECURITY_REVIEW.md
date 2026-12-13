# CAMPUSLY Pilot Security Review

## 1. Trust Boundaries & Architecture
- **Browser / Client (`"use client"`):** Treated as untrusted. Holds only public Next.js/Supabase client keys (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`) and user session cookies. No direct database trust without RLS.
- **Next.js App & API Layer (`app/api/v1/**`, `proxy.ts`, `modules/**`):** Validates inputs with Zod, resolves active tenant context (`tenant.collegeId`, `tenant.userId`, role) server-side, enforces route-level RBAC/permissions, applies rate limits, emits `audit_logs` records for sensitive actions, and returns sanitized envelopes.
- **Database Layer (Supabase PostgreSQL):** Enforces tenant boundaries via composite foreign keys `(college_id, ...)` and Row Level Security (`RLS`) policies across migrations `202612120001` through `202612120008`.
- **Service Role Boundary (`lib/supabase/admin.ts`):** Marked `server-only`; strictly restricted to bootstrap/admin/audit/webhook tasks that require bypassing user RLS and never exposed to client bundles.

## 2. Implemented Controls (Verified in Codebase)
- **HTTP Security Headers (`next.config.ts`):**
  - `Content-Security-Policy` (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`, `poweredByHeader: false`, and HSTS in production (`Strict-Transport-Security`).
- **Log & Error Redaction (`lib/observability/logger.ts`, `lib/http/errors.ts`):**
  - `scrubStringSecrets()` strips `Bearer` tokens, JWT strings (`eyJ...`), and `postgres://` connection strings; sensitive keys (`authorization`, `cookie`, `token`, `secret`, `password`, `service_role`) are redacted before structured logging.
- **Signed QR Check-In Tokens (`lib/security/qr-token.ts`):**
  - HMAC-SHA256 verification scoped to event/check-in state rather than trusting raw client IDs.
- **Upload & Privacy Safety:**
  - Private storage URLs/paths validated before signing (`lib/storage/validation.ts`).
  - Self-service privacy endpoints (`/api/v1/privacy/export`, `/api/v1/privacy/deletion`) enforce strict `tenant.collegeId` + `tenant.userId` scoping and log audit events.
- **CI Guardrails (`.github/workflows/ci.yml`):**
  - Checks that no `.env` files (other than `.env.example`) or secret patterns (`service_role`, private key blocks, hardcoded JWTs) are committed, alongside `format:check`, `lint`, `typecheck`, `test`, and `build`.

## 3. Residual Risks & Pre-Pilot Required Actions
1. **Live Database RLS Verification (`npm run test:rls`):** Must be executed against a running local/staging Supabase instance once Docker/Supabase credentials are provisioned before admitting external pilot users.
2. **Distributed Rate Limiting:** Current in-memory limiter (`lib/security/rate-limit.ts`) protects single-instance deployments; if scaling horizontally across multiple serverless workers, configure a shared store (e.g. Upstash Redis) or Vercel WAF rate limits.
3. **XSS & CSP Tightening:** `next.config.ts` currently permits `'unsafe-inline'` in `script-src`/`style-src` for Next.js runtime compatibility; move to nonce-based CSP if stricter script execution guarantees are required post-pilot.
4. **Key Rotation & Webhook Verification:** Ensure `SUPABASE_SERVICE_ROLE_KEY`, QR signing secrets, and webhook signing secrets are rotated immediately upon suspected exposure and stored exclusively in platform secret managers.
