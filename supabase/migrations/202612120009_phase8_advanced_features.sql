-- Phase 8: Advanced Features (Opt-In Tenant Feature Flags, Certificates, Co-Curricular Transcript, Team Finder)
-- Forward-only migration strictly preserving Phases 1–7 tenant isolation and composite FK invariants.

-- ============================================================================
-- 1. Opt-In Per-Tenant Feature Flags on public.colleges
-- ============================================================================
ALTER TABLE public.colleges
  ADD COLUMN IF NOT EXISTS feature_flags jsonb NOT NULL DEFAULT
    '{"certificates_enabled": false, "transcript_enabled": false, "calendar_export_enabled": true, "team_finder_enabled": false}'::jsonb;

ALTER TABLE public.colleges
  ADD CONSTRAINT colleges_feature_flags_object_check
  CHECK (
    jsonb_typeof(feature_flags) = 'object'
    AND (NOT (feature_flags ? 'certificates_enabled') OR jsonb_typeof(feature_flags->'certificates_enabled') = 'boolean')
    AND (NOT (feature_flags ? 'transcript_enabled') OR jsonb_typeof(feature_flags->'transcript_enabled') = 'boolean')
    AND (NOT (feature_flags ? 'calendar_export_enabled') OR jsonb_typeof(feature_flags->'calendar_export_enabled') = 'boolean')
    AND (NOT (feature_flags ? 'team_finder_enabled') OR jsonb_typeof(feature_flags->'team_finder_enabled') = 'boolean')
  );

-- ============================================================================
-- 2. Verified Event Certificates
-- ============================================================================
CREATE TABLE public.event_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  registration_id uuid NOT NULL,
  certificate_code text NOT NULL CHECK (char_length(btrim(certificate_code)) BETWEEN 8 AND 64),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 160),
  issued_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  issued_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  UNIQUE (college_id, event_id, user_id),
  UNIQUE (college_id, certificate_code),
  CONSTRAINT event_certificates_member_same_tenant_fk
    FOREIGN KEY (college_id, user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT event_certificates_attendance_same_tenant_fk
    FOREIGN KEY (college_id, event_id, registration_id)
    REFERENCES public.event_attendance (college_id, event_id, registration_id)
    ON DELETE CASCADE
);

CREATE INDEX event_certificates_user_idx
  ON public.event_certificates (college_id, user_id, issued_at DESC);

ALTER TABLE public.event_certificates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "event_certificates_select_own_or_staff"
  ON public.event_certificates FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      user_id = auth.uid()
      OR public.has_college_permission(college_id, 'event.checkin')
      OR public.has_college_permission(college_id, 'event.approve')
    )
  );

CREATE POLICY "event_certificates_insert_staff"
  ON public.event_certificates FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND issued_by = auth.uid()
    AND (
      public.has_college_permission(college_id, 'event.checkin')
      OR public.has_college_permission(college_id, 'event.approve')
    )
  );

CREATE POLICY "event_certificates_update_staff"
  ON public.event_certificates FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'event.checkin')
      OR public.has_college_permission(college_id, 'event.approve')
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'event.checkin')
      OR public.has_college_permission(college_id, 'event.approve')
    )
  );

-- ============================================================================
-- 3. Campus Team Finder
-- ============================================================================
CREATE TABLE public.team_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  event_id uuid,
  creator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 5 AND 1000),
  needed_roles text[] NOT NULL DEFAULT '{}' CHECK (cardinality(needed_roles) <= 8),
  max_team_size integer NOT NULL DEFAULT 4 CHECK (max_team_size BETWEEN 2 AND 10),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, id),
  CONSTRAINT team_posts_event_same_tenant_fk
    FOREIGN KEY (college_id, event_id)
    REFERENCES public.events (college_id, id)
    ON DELETE SET NULL,
  CONSTRAINT team_posts_creator_same_tenant_fk
    FOREIGN KEY (college_id, creator_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE TRIGGER team_posts_set_updated_at
  BEFORE UPDATE ON public.team_posts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX team_posts_college_status_idx
  ON public.team_posts (college_id, status, created_at DESC);

CREATE TABLE public.team_join_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  team_post_id uuid NOT NULL,
  applicant_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 500),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn')),
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, team_post_id, applicant_id),
  CONSTRAINT team_join_requests_post_same_tenant_fk
    FOREIGN KEY (college_id, team_post_id)
    REFERENCES public.team_posts (college_id, id)
    ON DELETE CASCADE,
  CONSTRAINT team_join_requests_applicant_same_tenant_fk
    FOREIGN KEY (college_id, applicant_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX team_join_requests_post_idx
  ON public.team_join_requests (college_id, team_post_id, status, created_at DESC);

ALTER TABLE public.team_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_join_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "team_posts_select_active_members"
  ON public.team_posts FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND NOT public.is_blocked_between(college_id, auth.uid(), creator_id)
  );

CREATE POLICY "team_posts_insert_own"
  ON public.team_posts FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND creator_id = auth.uid()
  );

CREATE POLICY "team_posts_update_creator_or_moderator"
  ON public.team_posts FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      creator_id = auth.uid()
      OR public.has_college_permission(college_id, 'social.moderate')
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      creator_id = auth.uid()
      OR public.has_college_permission(college_id, 'social.moderate')
    )
  );

CREATE POLICY "team_join_requests_select_involved"
  ON public.team_join_requests FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      applicant_id = auth.uid()
      OR EXISTS (
        SELECT 1
        FROM public.team_posts tp
        WHERE tp.college_id = team_join_requests.college_id
          AND tp.id = team_join_requests.team_post_id
          AND tp.creator_id = auth.uid()
      )
    )
  );

CREATE POLICY "team_join_requests_insert_applicant"
  ON public.team_join_requests FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND applicant_id = auth.uid()
    AND status = 'pending'
    AND EXISTS (
      SELECT 1
      FROM public.team_posts tp
      WHERE tp.college_id = team_join_requests.college_id
        AND tp.id = team_join_requests.team_post_id
        AND tp.status = 'open'
        AND tp.creator_id <> auth.uid()
        AND NOT public.is_blocked_between(college_id, auth.uid(), tp.creator_id)
    )
  );

CREATE POLICY "team_join_requests_update_creator_or_applicant"
  ON public.team_join_requests FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      (applicant_id = auth.uid() AND status = 'pending')
      OR EXISTS (
        SELECT 1
        FROM public.team_posts tp
        WHERE tp.college_id = team_join_requests.college_id
          AND tp.id = team_join_requests.team_post_id
          AND tp.creator_id = auth.uid()
      )
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      (applicant_id = auth.uid() AND status = 'withdrawn')
      OR EXISTS (
        SELECT 1
        FROM public.team_posts tp
        WHERE tp.college_id = team_join_requests.college_id
          AND tp.id = team_join_requests.team_post_id
          AND tp.creator_id = auth.uid()
      )
    )
  );
