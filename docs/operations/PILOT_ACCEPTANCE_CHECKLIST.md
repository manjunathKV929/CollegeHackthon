# CAMPUSLY Pilot Acceptance Checklist

Use this checklist to sign off **Phase 7 — Pilot Readiness** prior to onboarding the first live campus tenant.

## A. Automated Code & Build Gates (Run in CI & Locally)
- [ ] `npm run format:check` passes cleanly
- [ ] `npm run lint` passes with 0 errors
- [ ] `npm run typecheck` (`tsc --noEmit`) passes cleanly
- [ ] `npm run test` (Vitest unit + security suites) passes with 0 failures and 0 skipped tests
- [ ] `npm run build` (`next build --webpack`) completes with 0 errors
- [ ] CI secret checks pass (no committed `.env*` secrets or hardcoded tokens/private keys)

## B. Environment-Dependent Verification Gates (Staging / Local Docker)
- [ ] Configure `.env.local` or staging environment variables with test Supabase project credentials
- [ ] Apply all migrations (`202612120001` through `202612120008`) cleanly
- [ ] Run `npm run test:rls` against live Supabase PostgreSQL (`tests/integration/supabase-rls.test.ts`) and verify 0 cross-tenant leaks across all 12 scenarios (including Phase 7 privacy tables)
- [ ] Install Playwright Chromium (`npx playwright install chromium`) and run `npm run test:e2e` (`tests/e2e/pilot-accessibility.spec.ts`) against running staging/local server; verify 0 WCAG 2.2 AA violations on `/`, `/login`, and `/home`
- [ ] Run `k6 run tests/load/k6-pilot-smoke.js` against staging and verify `http_req_failed < 1%` and `p(95) < 500ms`

## C. Security, Privacy & Operations Sign-Off
- [ ] HTTP security headers (`CSP`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS in prod) verified on live staging responses
- [ ] Log output sampled and confirmed free of `Bearer` tokens, JWT strings, cookies, and `postgres://` URLs
- [ ] Self-service data export (`GET /api/v1/privacy/export`) and deletion request/cancel flow (`/settings`) tested end-to-end
- [ ] Staging backup & restore drill completed per `docs/operations/BACKUP_AND_RESTORE.md` within RTO/RPO targets
- [ ] Pilot support contacts and moderation escalation workflow reviewed with College Admin stakeholders (`docs/operations/PRIVACY_AND_SUPPORT_GUIDE.md`)

**Sign-Off:**
- Engineering Owner: ______________________ Date: __________
- Security / Operations Reviewer: _____________ Date: __________
- Campus Pilot Lead: ________________________ Date: __________
