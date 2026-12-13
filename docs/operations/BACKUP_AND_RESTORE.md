# CAMPUSLY Backup and Restore Runbook

## 1. Recovery Objectives (Pilot Target)
- **RPO (Recovery Point Objective):** <= 24 hours via daily automated backups (<= 15 minutes when Point-in-Time Recovery / WAL archiving is enabled in production Supabase).
- **RTO (Recovery Time Objective):** <= 60 minutes to restore database and verify authentication, RLS, and critical API endpoints in a clean target project.

## 2. Scope of Backups
1. **PostgreSQL Database (`public` + `auth` schemas):**
   - Tenant & RBAC records (`colleges`, `college_domains`, `invitations`, `college_memberships`, `roles`, `permissions`, `role_permissions`, `user_role_assignments`).
   - Identity & academics (`profiles`, `departments`, `academic_terms`).
   - Campus modules (`clubs`, `club_memberships`, `club_role_assignments`, `events`, `event_registrations`, `event_waitlist`, `event_attendance`, `posts`, `comments`, `opportunities`, `announcements`, `notifications`, `notification_preferences`).
   - Governance & privacy (`audit_logs`, `reports`, `moderation_actions`, `data_export_requests`, `deletion_requests`).
2. **Private Supabase Storage Buckets:**
   - Campus avatars, club logos, event banners, and opportunity attachments stored behind signed URLs.
3. **Configuration & Migrations:**
   - Git-tracked migrations under `supabase/migrations/` (`202612120001` through `202612120008`) and environment variable inventory (never commit raw `.env` secrets).

## 3. Pre-Migration Backup Gate
Before running any schema migration against staging or production:
1. Trigger an on-demand Supabase database snapshot / verify latest WAL checkpoint timestamp.
2. Confirm rollback/forward-fix SQL script is reviewed for destructive changes.
3. Run `supabase db push --dry-run` or inspect migration diff against staging first.

## 4. Restore & Verification Drill Procedure
Execute at least once prior to pilot launch against a non-production staging target:
1. Provision or select an isolated staging Supabase project (`RESTORE_TARGET_PROJECT_REF`).
2. Restore the latest daily snapshot or PITR timestamp to the staging project.
3. Point staging `.env` variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) at the restored target (never mix production and staging credentials).
4. Run post-restore sanity verification:
   - Confirm row counts across `colleges`, `college_memberships`, `events`, `posts`, and `audit_logs`.
   - Verify RLS is enabled on every tenant table (`SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public';`).
   - Run the two-tenant RLS integration suite against the restored staging instance (`npm run test:rls`).
   - Hit `GET /api/v1/health` and sign in as a staging pilot account to verify `/home`, `/events`, `/clubs`, and `/settings`.
5. Record drill date, restored timestamp, observed RTO, and sign-off in the Pilot Acceptance Checklist.
