# CAMPUSLY Privacy Workflows and Pilot Support Guide

## 1. Self-Service Privacy Workflows (`/settings`)
Signed-in campus members can manage their personal campus data from **Privacy** (`/settings`):

1. **Export My Campus Data (`GET /api/v1/privacy/export`):**
   - Generates an immediate JSON export scoped strictly to the member's active `college_id` and `user_id` (`profile`, `membership`, `clubMemberships`, `eventRegistrations`, `posts`, `notificationPreferences`).
   - Records an audit log entry (`privacy.data_exported`) and inserts a `data_export_requests` row (`202612120008_phase7_privacy_workflows.sql`).
2. **Request Account Deletion (`POST /api/v1/privacy/deletion`):**
   - Creates a single active `pending_review` entry in `deletion_requests` for `(college_id, user_id)` with optional reason text and writes `privacy.deletion_requested` to `audit_logs`.
   - Prevents duplicate concurrent `pending_review` or `approved` deletion requests (`409` conflict via `deletion_requests_active_unique_idx`).
3. **Cancel Pending Deletion (`DELETE /api/v1/privacy/deletion`):**
   - Allows the member to cancel their own `pending_review` deletion request (`status = 'cancelled'`) before fulfillment and logs `privacy.deletion_cancelled`.

## 2. Admin & Support Fulfillment Procedure
When a student or faculty member submits a deletion request or opens a support ticket:
1. **Verify Identity & Tenant Scope:** Confirm the requester holds an active membership in the target college and verify the `deletion_requests` row (`college_id`, `user_id`).
2. **Audit Review:** Inspect `audit_logs` in `/admin/audit` for abuse/security holds if applicable.
3. **Fulfillment:**
   - Export or erase user-owned records in accordance with institutional retention rules (preserving required anonymized audit integrity where mandated).
   - Remove the `college_memberships` / auth user record via trusted server tooling after grace-period verification, and mark `deletion_requests.status = 'completed'`.

## 3. Pilot Support Triage Matrix
| Symptom | First Check | Owner |
| --- | --- | --- |
| Login / domain rejected | Verify college domain in `college_domains` or invite status in `invitations` | College Admin (`/admin/members`) |
| 403 Forbidden on campus route | Check member role & active status in `college_memberships` | College Admin (`/admin/members`) |
| Feed / upload media fails | Confirm private bucket policy and MIME/size constraints (`lib/storage/validation.ts`) | Platform Support |
| Abuse / unsafe content report | Triage in `/admin/moderation` and record enforcement action in `audit_logs` | College Admin |
| Urgent security incident | Suspend affected account, rotate keys, export `audit_logs` for correlation ID | Platform Engineering |
