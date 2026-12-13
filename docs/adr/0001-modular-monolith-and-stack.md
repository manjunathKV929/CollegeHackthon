# ADR 0001 — Modular Monolith and Core Stack

**Status:** Accepted  
**Date:** 2026-12-08  
**Phase:** Phase 0 — Repository and Foundation

## Context
CAMPUSLY serves as a college-scoped community and campus operating system starting with one pilot college while supporting multiple independent colleges without architectural redesign. We need rapid iteration, clear module boundaries, strict type safety, minimal operational overhead, and free-tier-friendly deployment during pilot.

## Decision
1. **Modular monolith:** Build a single Next.js App Router application organized into explicit domain modules under `modules/` (`identity`, `tenancy`, `authorization`, `departments`, `clubs`, `events`, `social`, `opportunities`, `notifications`, `moderation`, `analytics`).
2. **TypeScript strict mode + Zod:** Enforce `strict: true` and `noUncheckedIndexedAccess: true` in TypeScript and validate all external inputs at trust boundaries using Zod.
3. **Styling & UI:** Use Tailwind CSS and accessible component primitives under `components/ui/` following `Design.md` tokens.
4. **Database & Auth (Phase 1+):** Use PostgreSQL via Supabase with Supabase Auth and private Storage behind server-side domain services and PostgreSQL Row Level Security (RLS).
5. **Testing:** Use Vitest for unit/integration/security tests and Playwright for E2E journeys.

## Alternatives Considered
- **Microservices:** Rejected due to premature operational complexity, distributed transaction overhead, and slower early delivery.
- **Client-only SPA + separate backend:** Rejected in favor of Next.js Server Components, Route Handlers, and unified deployment.

## Security & Privacy Impact
- Keeps authentication, tenant resolution, and authorization enforcement on trusted server boundaries.
- Prevents secret or service-role credential leakage into browser bundles.
- Allows straightforward auditing and centralized rate limiting/validation.

## Consequences
- Domain boundaries must be respected via imports so modules remain cohesive and extractable later if scale demands.
- All database schema changes must be forward-only versioned migrations.
