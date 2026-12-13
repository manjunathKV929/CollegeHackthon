# ADR 0002 — Multi-Tenant Isolation Strategy

**Status:** Accepted  
**Date:** 2026-12-08  
**Phase:** Phase 0 — Repository and Foundation

## Context
Although CAMPUSLY pilots with one college, `PRD.md` and `SECURITY_MODEL.md` require strict logical isolation across multiple colleges from the first schema migration. College A must never read, write, infer, or administer College B's private records.

## Decision
1. **Tenant root:** `colleges` is the tenant root. Every tenant-owned table includes a non-null `college_id`.
2. **Server-resolved tenant context:** Protected endpoints and server actions resolve active college membership server-side from the authenticated session and database membership records. Client-supplied `college_id`, headers, or slugs are never treated as authority.
3. **Defense in depth with PostgreSQL RLS:** Every tenant-owned table enables Row Level Security using hardened helper functions (`is_active_college_member`, `has_college_permission`) with fixed `search_path` and minimal grants.
4. **Composite foreign keys:** Cross-table tenant references use composite keys `(college_id, id)` to make cross-tenant relational links impossible at the database layer.
5. **Private storage & scoped channels:** Uploaded files are private by default and served only via short-lived signed URLs after authorization; realtime subscriptions and analytics/search queries are strictly tenant-scoped.
6. **Mandatory release-gate tests:** Synthetic two-tenant (College A / College B) negative isolation tests are required before any tenant-backed feature ships.

## Alternatives Considered
- **Separate databases per college:** Rejected for MVP/pilot due to high provisioning and migration management overhead.
- **Application-only `WHERE college_id = ...` filtering:** Rejected because a single missed query filter would expose cross-tenant data; RLS and composite FKs provide database-level enforcement.

## Security & Privacy Impact
- Eliminates single-point authorization failures across API handlers, background jobs, search, counts, and storage.
- Requires careful review of `SECURITY DEFINER` RLS helpers to avoid policy recursion or privilege escalation.

## Consequences
- Every schema migration adding a tenant-owned table must include `college_id`, indexes, composite FKs where applicable, RLS policies, and negative cross-tenant tests.
