-- Remediation Phase 4: Tenant Isolation Integrity, FK Cascade Safety, Constraints, and Composite Indexes
-- Forward-only migration building on Phases 1-3 + Remediation Phases 2-3 without resetting data.

-- ============================================================================
-- 1. Protect Immutable & Platform-Governed Columns on public.colleges
-- ============================================================================
CREATE OR REPLACE FUNCTION public.protect_colleges_immutable_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'colleges.id is immutable';
  END IF;

  -- Privileged backend / migration / service_role callers retain full maintenance authority
  -- (while still preventing primary key mutation above).
  IF current_user IN ('postgres', 'supabase_admin', 'service_role')
     OR COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF NEW.slug IS DISTINCT FROM OLD.slug THEN
    RAISE EXCEPTION 'colleges.slug cannot be modified after creation';
  END IF;

  IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'colleges.created_by is immutable';
  END IF;

  IF NOT public.is_platform_operator() THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
       OR NEW.verified_at IS DISTINCT FROM OLD.verified_at THEN
      RAISE EXCEPTION 'Only platform operators may modify college verification status or metadata';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS colleges_protect_immutable_columns ON public.colleges;
CREATE TRIGGER colleges_protect_immutable_columns
  BEFORE UPDATE ON public.colleges
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_colleges_immutable_columns();

-- ============================================================================
-- 2. Validate user_role_assignments Scope Consistency & Same-Tenant Targets
-- ============================================================================
CREATE OR REPLACE FUNCTION public.validate_user_role_assignment_scope()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_role_scope_type text;
  v_role_college_id uuid;
  v_role_name text;
BEGIN
  SELECT r.scope_type, r.college_id, r.name
    INTO v_role_scope_type, v_role_college_id, v_role_name
  FROM public.roles r
  WHERE r.id = NEW.role_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced role % does not exist', NEW.role_id;
  END IF;

  IF v_role_scope_type = 'platform' THEN
    RAISE EXCEPTION 'Platform-scoped roles cannot be assigned inside user_role_assignments';
  END IF;

  IF v_role_college_id IS NOT NULL AND v_role_college_id IS DISTINCT FROM NEW.college_id THEN
    RAISE EXCEPTION 'Custom role % belongs to a different college', NEW.role_id;
  END IF;

  IF NEW.scope_type IS DISTINCT FROM v_role_scope_type THEN
    RAISE EXCEPTION 'Role % requires scope_type %, got %', v_role_name, v_role_scope_type, NEW.scope_type;
  END IF;

  IF NEW.scope_type = 'college' THEN
    IF NEW.scope_id IS NOT NULL THEN
      RAISE EXCEPTION 'College-scoped role assignment must have NULL scope_id';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.scope_id IS NULL THEN
    RAISE EXCEPTION 'Scope ID is required for % role assignments', NEW.scope_type;
  END IF;

  IF NEW.scope_type = 'department' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.departments d
      WHERE d.id = NEW.scope_id
        AND d.college_id = NEW.college_id
    ) THEN
      RAISE EXCEPTION 'Department scope % does not belong to college %', NEW.scope_id, NEW.college_id;
    END IF;
  ELSIF NEW.scope_type = 'club' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.clubs c
      WHERE c.id = NEW.scope_id
        AND c.college_id = NEW.college_id
    ) THEN
      RAISE EXCEPTION 'Club scope % does not belong to college %', NEW.scope_id, NEW.college_id;
    END IF;
  ELSIF NEW.scope_type = 'event' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.id = NEW.scope_id
        AND e.college_id = NEW.college_id
    ) THEN
      RAISE EXCEPTION 'Event scope % does not belong to college %', NEW.scope_id, NEW.college_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_role_assignments_validate_scope_trg ON public.user_role_assignments;
CREATE TRIGGER user_role_assignments_validate_scope_trg
  BEFORE INSERT OR UPDATE ON public.user_role_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_user_role_assignment_scope();

-- ============================================================================
-- 3. Unblock Safe Account Deletion on Governance Metadata FKs
-- ============================================================================
-- invitations.created_by -> nullable + ON DELETE SET NULL
ALTER TABLE public.invitations
  ALTER COLUMN created_by DROP NOT NULL;

ALTER TABLE public.invitations
  DROP CONSTRAINT IF EXISTS invitations_created_by_fkey;

ALTER TABLE public.invitations
  ADD CONSTRAINT invitations_created_by_fkey
  FOREIGN KEY (created_by)
  REFERENCES auth.users(id)
  ON DELETE SET NULL;

-- departments.head_user_id -> PG 15 column-level ON DELETE SET NULL (preserves college_id)
ALTER TABLE public.departments
  DROP CONSTRAINT IF EXISTS departments_head_same_tenant_fk;

ALTER TABLE public.departments
  ADD CONSTRAINT departments_head_same_tenant_fk
  FOREIGN KEY (college_id, head_user_id)
  REFERENCES public.college_memberships (college_id, user_id)
  ON DELETE SET NULL (head_user_id);

-- event_certificates.issued_by -> nullable + ON DELETE SET NULL
ALTER TABLE public.event_certificates
  ALTER COLUMN issued_by DROP NOT NULL;

ALTER TABLE public.event_certificates
  DROP CONSTRAINT IF EXISTS event_certificates_issued_by_fkey;

ALTER TABLE public.event_certificates
  ADD CONSTRAINT event_certificates_issued_by_fkey
  FOREIGN KEY (issued_by)
  REFERENCES auth.users(id)
  ON DELETE SET NULL;

-- ============================================================================
-- 4. Missing Composite Tenant FK & Strict Feature-Flag Keys Check
-- ============================================================================
ALTER TABLE public.event_feedback
  DROP CONSTRAINT IF EXISTS event_feedback_member_same_tenant_fk;

ALTER TABLE public.event_feedback
  ADD CONSTRAINT event_feedback_member_same_tenant_fk
  FOREIGN KEY (college_id, user_id)
  REFERENCES public.college_memberships (college_id, user_id)
  ON DELETE CASCADE;

ALTER TABLE public.colleges
  DROP CONSTRAINT IF EXISTS colleges_feature_flags_keys_check;

ALTER TABLE public.colleges
  ADD CONSTRAINT colleges_feature_flags_keys_check
  CHECK (
    (
      feature_flags
      - ARRAY['certificates_enabled', 'transcript_enabled', 'calendar_export_enabled', 'team_finder_enabled']
    ) = '{}'::jsonb
  );

-- ============================================================================
-- 5. Composite Cursor Pagination & Tenant-Scoped Foreign-Key Indexes
-- ============================================================================
-- Tenancy & RBAC
CREATE INDEX IF NOT EXISTS colleges_status_created_idx
  ON public.colleges (status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS college_domains_college_status_idx
  ON public.college_domains (college_id, status);

CREATE INDEX IF NOT EXISTS college_memberships_college_status_created_idx
  ON public.college_memberships (college_id, status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS college_memberships_user_created_idx
  ON public.college_memberships (user_id, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS college_memberships_college_dept_idx
  ON public.college_memberships (college_id, department_id)
  WHERE department_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS invitations_college_state_idx
  ON public.invitations (college_id, accepted_at, expires_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS user_role_assignments_scope_idx
  ON public.user_role_assignments (college_id, role_id, scope_type, scope_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS audit_logs_college_created_id_idx
  ON public.audit_logs (college_id, created_at DESC, id DESC);

-- Departments & Clubs
CREATE INDEX IF NOT EXISTS departments_college_status_name_idx
  ON public.departments (college_id, status, name ASC, id ASC);

CREATE INDEX IF NOT EXISTS clubs_college_dept_idx
  ON public.clubs (college_id, department_id)
  WHERE department_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS club_memberships_user_status_idx
  ON public.club_memberships (college_id, user_id, status);

-- Events
CREATE INDEX IF NOT EXISTS events_college_status_starts_idx
  ON public.events (college_id, status, starts_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS events_college_club_idx
  ON public.events (college_id, club_id, starts_at ASC, id ASC)
  WHERE club_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS events_college_dept_idx
  ON public.events (college_id, department_id, starts_at ASC, id ASC)
  WHERE department_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS event_approvals_event_created_idx
  ON public.event_approvals (college_id, event_id, created_at DESC);

CREATE INDEX IF NOT EXISTS event_registrations_user_status_idx
  ON public.event_registrations (college_id, user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS event_feedback_event_idx
  ON public.event_feedback (college_id, event_id, status, created_at DESC);

-- Social & Moderation
CREATE INDEX IF NOT EXISTS posts_college_status_feed_idx
  ON public.posts (college_id, status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS posts_college_author_idx
  ON public.posts (college_id, author_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS posts_college_club_idx
  ON public.posts (college_id, club_id, created_at DESC, id DESC)
  WHERE club_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS post_media_post_sort_idx
  ON public.post_media (college_id, post_id, sort_order ASC);

CREATE INDEX IF NOT EXISTS post_reactions_post_idx
  ON public.post_reactions (college_id, post_id);

CREATE INDEX IF NOT EXISTS saved_posts_user_created_idx
  ON public.saved_posts (college_id, user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS blocks_blocker_idx
  ON public.blocks (college_id, blocker_id);

CREATE INDEX IF NOT EXISTS blocks_blocked_idx
  ON public.blocks (college_id, blocked_id);

CREATE INDEX IF NOT EXISTS moderation_actions_college_created_idx
  ON public.moderation_actions (college_id, created_at DESC, id DESC);

-- Opportunities, Announcements, Notifications, Privacy & Advanced
CREATE INDEX IF NOT EXISTS opportunities_college_status_created_idx
  ON public.opportunities (college_id, status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS announcements_college_audience_idx
  ON public.announcements (college_id, status, audience_scope, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS notifications_unread_idx
  ON public.notifications (college_id, user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS deletion_requests_college_status_idx
  ON public.deletion_requests (college_id, status, requested_at DESC);

CREATE INDEX IF NOT EXISTS event_certificates_event_idx
  ON public.event_certificates (college_id, event_id, revoked_at);

CREATE INDEX IF NOT EXISTS team_posts_event_idx
  ON public.team_posts (college_id, event_id, status, created_at DESC)
  WHERE event_id IS NOT NULL;
