-- Phase 6: Faculty Dashboard, Announcements, External Opportunities, Expiration, and In-App Notifications
-- Forward-only migration building on Phases 1–5 tenant, department, and RBAC isolation.

-- ============================================================================
-- 1. External Opportunities (Tenant-Scoped Content Only)
-- ============================================================================
CREATE TABLE public.opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 160),
  opportunity_type text NOT NULL
    CHECK (opportunity_type IN ('hackathon', 'internship', 'fellowship', 'scholarship', 'competition', 'research', 'workshop')),
  organizer text NOT NULL CHECK (char_length(btrim(organizer)) BETWEEN 2 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  source_url text NOT NULL CHECK (source_url ~ '^https://'),
  registration_url text CHECK (registration_url IS NULL OR registration_url ~ '^https://'),
  location_mode text NOT NULL DEFAULT 'online' CHECK (location_mode IN ('onsite', 'online', 'hybrid')),
  starts_at timestamptz,
  deadline_at timestamptz,
  eligibility text NOT NULL DEFAULT 'all_students',
  verification_state text NOT NULL DEFAULT 'unverified'
    CHECK (verification_state IN ('unverified', 'pending_review', 'verified', 'rejected')),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'published', 'rejected', 'expired', 'archived')),
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT opportunities_creator_same_tenant_fk
    FOREIGN KEY (college_id, created_by)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE RESTRICT
);

CREATE TRIGGER opportunities_set_updated_at
  BEFORE UPDATE ON public.opportunities
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX opportunities_college_status_deadline_idx
  ON public.opportunities (college_id, status, deadline_at);

-- ============================================================================
-- 2. Announcements (Audience & Department Scoped)
-- ============================================================================
CREATE TABLE public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  department_id uuid,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 160),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  audience_scope text NOT NULL DEFAULT 'college'
    CHECK (audience_scope IN ('college', 'department', 'students_only', 'faculty_only')),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (audience_scope <> 'department' OR department_id IS NOT NULL),
  CONSTRAINT announcements_department_same_tenant_fk
    FOREIGN KEY (college_id, department_id)
    REFERENCES public.departments (college_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT announcements_creator_same_tenant_fk
    FOREIGN KEY (college_id, created_by)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE RESTRICT
);

CREATE TRIGGER announcements_set_updated_at
  BEFORE UPDATE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX announcements_college_created_idx
  ON public.announcements (college_id, created_at DESC, id DESC);

-- ============================================================================
-- 3. In-App Notifications & Preferences
-- ============================================================================
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  payload_safe jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_member_same_tenant_fk
    FOREIGN KEY (college_id, user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX notifications_user_feed_idx
  ON public.notifications (college_id, user_id, created_at DESC, id DESC);

CREATE TABLE public.notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel text NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app', 'email')),
  category text NOT NULL
    CHECK (category IN ('approvals', 'events', 'clubs', 'opportunities', 'announcements', 'social')),
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, user_id, channel, category),
  CONSTRAINT notification_prefs_member_same_tenant_fk
    FOREIGN KEY (college_id, user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE TRIGGER notification_preferences_set_updated_at
  BEFORE UPDATE ON public.notification_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. Helper Functions (Expiration & Audience Scoping)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.expire_due_opportunities(target_college_id uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.opportunities
  SET status = 'expired'
  WHERE status = 'published'
    AND deadline_at IS NOT NULL
    AND deadline_at <= now()
    AND (target_college_id IS NULL OR college_id = target_college_id);

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.can_view_announcement(
  target_college_id uuid,
  target_announcement_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.announcements a
    JOIN public.college_memberships cm
      ON cm.college_id = a.college_id
      AND cm.user_id = auth.uid()
      AND cm.status = 'active'
    JOIN public.colleges c
      ON c.id = a.college_id
      AND c.status = 'verified'
    WHERE a.college_id = target_college_id
      AND a.id = target_announcement_id
      AND (
        a.created_by = auth.uid()
        OR public.has_college_permission(a.college_id, 'college.update')
        OR (
          a.status = 'published'
          AND (
            a.audience_scope = 'college'
            OR (a.audience_scope = 'students_only' AND cm.membership_type = 'student')
            OR (a.audience_scope = 'faculty_only' AND cm.membership_type IN ('faculty', 'staff', 'admin'))
            OR (
              a.audience_scope = 'department'
              AND a.department_id IS NOT NULL
              AND (
                cm.department_id = a.department_id
                OR public.has_college_permission(a.college_id, 'announcement.create', 'department', a.department_id)
              )
            )
          )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.expire_due_opportunities(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_announcement(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.expire_due_opportunities(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_announcement(uuid, uuid) TO authenticated;

-- ============================================================================
-- 5. Row Level Security Policies
-- ============================================================================
ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

-- opportunities:
CREATE POLICY "opportunities_select_scoped"
  ON public.opportunities FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      (status = 'published' AND (deadline_at IS NULL OR deadline_at > now()))
      OR created_by = auth.uid()
      OR public.has_college_permission(college_id, 'opportunity.approve')
    )
  );

CREATE POLICY "opportunities_insert_creator"
  ON public.opportunities FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND status = 'draft'
    AND verification_state = 'unverified'
    AND approved_by IS NULL
    AND approved_at IS NULL
    AND public.has_college_permission(college_id, 'opportunity.create')
  );

CREATE POLICY "opportunities_update_authorized"
  ON public.opportunities FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      created_by = auth.uid()
      OR public.has_college_permission(college_id, 'opportunity.approve')
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'opportunity.approve')
      OR (
        created_by = auth.uid()
        AND status IN ('draft', 'submitted', 'archived')
        AND verification_state IN ('unverified', 'pending_review')
        AND approved_by IS NULL
      )
    )
  );

-- announcements:
CREATE POLICY "announcements_select_audience_scoped"
  ON public.announcements FOR SELECT TO authenticated
  USING (public.can_view_announcement(college_id, id));

CREATE POLICY "announcements_insert_creator"
  ON public.announcements FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND status = 'draft'
    AND published_at IS NULL
    AND (
      public.has_college_permission(college_id, 'announcement.create')
      OR (
        department_id IS NOT NULL
        AND public.has_college_permission(college_id, 'announcement.create', 'department', department_id)
      )
    )
  );

CREATE POLICY "announcements_update_authorized"
  ON public.announcements FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      created_by = auth.uid()
      OR public.has_college_permission(college_id, 'college.update')
    )
  );

-- notifications & preferences:
CREATE POLICY "notifications_select_own"
  ON public.notifications FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_active_college_member(college_id)
  );

CREATE POLICY "notifications_update_own_read"
  ON public.notifications FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_active_college_member(college_id)
  )
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_active_college_member(college_id)
  );

CREATE POLICY "notification_preferences_manage_own"
  ON public.notification_preferences FOR ALL TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_active_college_member(college_id)
  )
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_active_college_member(college_id)
  );
