# ADR 0003 — Phase 1 Identity, Scoped RBAC, and Private Storage

**Status:** Accepted  
**Date:** 2026-12-12  
**Phase:** Phase 1 — Identity and Tenant Security

## Context
Phase 1 introduces authentication, institution onboarding/verification, college memberships, invitations, scoped RBAC, and private file storage. Multiple independent colleges must be strictly isolated from the first database migration.

## Decision
1. **Supabase Auth + Cookie SSR (`@supabase/ssr`):** Sessions are stored in cookies refreshed via `proxy.ts`, and server handlers validate identity exclusively via `supabase.auth.getUser()`.
2. **Server-only privileged credentials:** `SUPABASE_SERVICE_ROLE_KEY` is isolated behind `lib/env.server.ts` and `lib/supabase/admin.ts`, both guarded with `import "server-only"`.
3. **Database-enforced tenant integrity:**
   - Every tenant-owned table includes non-null `college_id`.
   - `user_role_assignments` references `college_memberships(college_id, user_id)` via a composite foreign key so a user cannot be granted a role in a college where they lack membership.
   - `SECURITY DEFINER` RLS helpers (`is_platform_operator`, `is_active_college_member`, `has_college_permission`, `shares_active_college`) pin `search_path = public, auth, pg_temp` and revoke `PUBLIC` execute grants.
4. **Private storage & magic-byte validation:** All uploads target the private `campus-private` bucket using `<college_id>/<category>/<user_id>/<uuid>.<ext>`, disallowing `image/svg+xml` and `text/html`, verifying leading file magic bytes server-side, and serving via short-lived (120s) tenant-checked signed URLs.

## Security & Privacy Impact
- Blocks cross-tenant reads, writes, role escalation, mass assignment, and profile enumeration at both API and PostgreSQL RLS layers.
- Prevents stored XSS via SVG/HTML upload execution.
- Live PostgreSQL RLS tests (`tests/integration/supabase-rls.test.ts`) require a running local Supabase/PostgreSQL instance (Docker).

## Consequences
- Every new tenant-owned table added in Phases 2–6 must mirror these RLS helper patterns and composite FKs.
