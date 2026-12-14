-- Remediation Phase 2: Critical Security & RLS Hardening
-- Forward-only migration resolving P0-1 through P0-5 security findings without resetting or wiping existing data.

-- ============================================================================
-- 1. Tighten Scoped RBAC Permission Helper (P0-1)
-- ============================================================================
-- When target_scope_type IS NULL, require a college-wide grant (scope_type = 'college').
-- Department/club/event-scoped roles no longer escalate to college-wide permissions.
CREATE OR REPLACE FUNCTION public.has_college_permission(
  target_college_id uuid,
  target_permission text,
  target_scope_type text DEFAULT NULL,
  target_scope_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.college_memberships cm
    JOIN public.colleges c ON c.id = cm.college_id
    JOIN public.user_role_assignments ura
      ON ura.college_id = cm.college_id
      AND ura.user_id = cm.user_id
    JOIN public.role_permissions rp ON rp.role_id = ura.role_id
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE cm.college_id = target_college_id
      AND cm.user_id = auth.uid()
      AND cm.status = 'active'
      AND c.status = 'verified'
      AND ura.revoked_at IS NULL
      AND p.permission_key = target_permission
      AND (
        ura.scope_type = 'college'
        OR (
          target_scope_type IS NOT NULL
          AND ura.scope_type = target_scope_type
          AND (target_scope_id IS NULL OR ura.scope_id = target_scope_id)
        )
      )
  );
$$;

-- Enforce profile visibility & blocks at the database RLS layer (P0-4)
CREATE OR REPLACE FUNCTION public.can_view_profile(target_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT
    target_user_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.college_memberships cm_viewer
        ON cm_viewer.user_id = auth.uid()
        AND cm_viewer.status = 'active'
      JOIN public.college_memberships cm_target
        ON cm_target.college_id = cm_viewer.college_id
        AND cm_target.user_id = target_user_id
        AND cm_target.status = 'active'
      JOIN public.colleges c
        ON c.id = cm_viewer.college_id
        AND c.status = 'verified'
      WHERE p.id = target_user_id
        AND NOT public.is_blocked_between(cm_viewer.college_id, auth.uid(), target_user_id)
        AND (
          p.profile_visibility = 'campus'
          OR (
            p.profile_visibility = 'followers_only'
            AND EXISTS (
              SELECT 1
              FROM public.follows f
              WHERE f.college_id = cm_viewer.college_id
                AND f.follower_id = auth.uid()
                AND f.followed_id = target_user_id
                AND f.status = 'accepted'
            )
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.can_view_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_view_profile(uuid) TO authenticated;

-- ============================================================================
-- 2. Lock Down Audit Logs From Direct Client Writes (P0-2)
-- ============================================================================
DROP POLICY IF EXISTS "audit_logs_insert_authenticated_actor" ON public.audit_logs;
REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM anon, authenticated;

-- ============================================================================
-- 3. Colleges, College Domains, and Profiles Visibility Hardening (P0-3 / P0-4)
-- ============================================================================
DROP POLICY IF EXISTS "colleges_select_scoped" ON public.colleges;
CREATE POLICY "colleges_select_scoped"
  ON public.colleges FOR SELECT TO authenticated
  USING (
    public.is_platform_operator()
    OR created_by = auth.uid()
    OR public.is_active_college_member(id)
    OR EXISTS (
      SELECT 1 FROM public.college_memberships cm
      WHERE cm.college_id = colleges.id
        AND cm.user_id = auth.uid()
        AND cm.status = 'pending'
    )
  );

DROP POLICY IF EXISTS "college_domains_select_member_or_operator" ON public.college_domains;
CREATE POLICY "college_domains_select_privileged"
  ON public.college_domains FOR SELECT TO authenticated
  USING (
    public.is_platform_operator()
    OR public.has_college_permission(college_id, 'college.domain.manage')
    OR public.has_college_permission(college_id, 'college.read')
    OR EXISTS (
      SELECT 1 FROM public.colleges c
      WHERE c.id = college_domains.college_id
        AND c.created_by = auth.uid()
        AND c.status = 'pending'
    )
  );

DROP POLICY IF EXISTS "college_domains_manage_admin_or_operator" ON public.college_domains;
CREATE POLICY "college_domains_manage_admin_or_operator"
  ON public.college_domains FOR ALL TO authenticated
  USING (
    public.is_platform_operator()
    OR public.has_college_permission(college_id, 'college.domain.manage')
  )
  WITH CHECK (
    public.is_platform_operator()
    OR public.has_college_permission(college_id, 'college.domain.manage')
    OR EXISTS (
      SELECT 1 FROM public.colleges c
      WHERE c.id = college_domains.college_id
        AND c.created_by = auth.uid()
        AND c.status = 'pending'
        AND college_domains.status = 'pending'
    )
  );

DROP POLICY IF EXISTS "profiles_select_self_or_same_active_college" ON public.profiles;
CREATE POLICY "profiles_select_visible"
  ON public.profiles FOR SELECT TO authenticated
  USING (public.can_view_profile(id));

-- ============================================================================
-- 4. Clubs & Club Memberships RLS Hardening (P0-1 / P0-4)
-- ============================================================================
DROP POLICY IF EXISTS "clubs_select_tenant_scoped" ON public.clubs;
CREATE POLICY "clubs_select_tenant_scoped"
  ON public.clubs FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      status = 'approved'
      OR created_by = auth.uid()
      OR public.has_college_permission(college_id, 'club.approve')
      OR (department_id IS NOT NULL AND public.has_college_permission(college_id, 'club.approve', 'department', department_id))
      OR public.has_college_permission(college_id, 'club.update', 'club', id)
    )
  );

DROP POLICY IF EXISTS "clubs_update_authorized" ON public.clubs;
CREATE POLICY "clubs_update_authorized"
  ON public.clubs FOR UPDATE TO authenticated
  USING (
    public.has_college_permission(college_id, 'club.approve')
    OR (department_id IS NOT NULL AND public.has_college_permission(college_id, 'club.approve', 'department', department_id))
    OR (
      status <> 'archived'
      AND public.has_college_permission(college_id, 'club.update', 'club', id)
    )
    OR (
      created_by = auth.uid()
      AND status IN ('draft', 'changes_requested')
    )
  )
  WITH CHECK (
    public.has_college_permission(college_id, 'club.approve')
    OR (department_id IS NOT NULL AND public.has_college_permission(college_id, 'club.approve', 'department', department_id))
    OR (
      status <> 'archived'
      AND public.has_college_permission(college_id, 'club.update', 'club', id)
    )
    OR (
      created_by = auth.uid()
      AND status IN ('draft', 'pending_approval', 'changes_requested')
      AND approved_by IS NULL
      AND approved_at IS NULL
    )
  );

DROP POLICY IF EXISTS "club_memberships_select_scoped" ON public.club_memberships;
CREATE POLICY "club_memberships_select_scoped"
  ON public.club_memberships FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      user_id = auth.uid()
      OR status = 'active'
      OR public.has_college_permission(college_id, 'club.member.manage', 'club', club_id)
      OR public.has_college_permission(college_id, 'club.approve')
    )
  );

DROP POLICY IF EXISTS "club_memberships_update_self_leave_or_manager" ON public.club_memberships;
CREATE POLICY "club_memberships_update_self_leave_or_manager"
  ON public.club_memberships FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      (user_id = auth.uid() AND status IN ('active', 'pending'))
      OR public.has_college_permission(college_id, 'club.member.manage', 'club', club_id)
      OR public.has_college_permission(college_id, 'club.approve')
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      (user_id = auth.uid() AND status = 'left' AND left_at IS NOT NULL)
      OR public.has_college_permission(college_id, 'club.member.manage', 'club', club_id)
      OR public.has_college_permission(college_id, 'club.approve')
    )
  );

-- ============================================================================
-- 5. Events & Certificates Scoped RLS Hardening (P0-1 / P0-4)
-- ============================================================================
DROP POLICY IF EXISTS "events_select_scoped" ON public.events;
CREATE POLICY "events_select_scoped"
  ON public.events FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      status IN ('published', 'completed')
      OR created_by = auth.uid()
      OR public.has_college_permission(college_id, 'event.approve')
      OR (department_id IS NOT NULL AND public.has_college_permission(college_id, 'event.approve', 'department', department_id))
      OR (club_id IS NOT NULL AND public.has_college_permission(college_id, 'event.create', 'club', club_id))
    )
  );

DROP POLICY IF EXISTS "events_update_authorized" ON public.events;
CREATE POLICY "events_update_authorized"
  ON public.events FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'event.approve')
      OR (department_id IS NOT NULL AND public.has_college_permission(college_id, 'event.approve', 'department', department_id))
      OR public.has_college_permission(college_id, 'event.publish')
      OR (club_id IS NOT NULL AND public.has_college_permission(college_id, 'event.publish', 'club', club_id))
      OR (created_by = auth.uid() AND status IN ('draft', 'submitted', 'changes_requested', 'approved', 'published'))
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'event.approve')
      OR (department_id IS NOT NULL AND public.has_college_permission(college_id, 'event.approve', 'department', department_id))
      OR public.has_college_permission(college_id, 'event.publish')
      OR (club_id IS NOT NULL AND public.has_college_permission(college_id, 'event.publish', 'club', club_id))
      OR (
        created_by = auth.uid()
        AND status IN ('draft', 'submitted', 'changes_requested', 'cancelled')
        AND approval_state IN ('not_submitted', 'pending', 'changes_requested')
      )
    )
  );

DROP POLICY IF EXISTS "event_approvals_select_authorized" ON public.event_approvals;
CREATE POLICY "event_approvals_select_authorized"
  ON public.event_approvals FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'event.approve')
      OR EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.college_id = event_approvals.college_id
          AND e.id = event_approvals.event_id
          AND (
            e.created_by = auth.uid()
            OR (e.department_id IS NOT NULL AND public.has_college_permission(event_approvals.college_id, 'event.approve', 'department', e.department_id))
          )
      )
    )
  );

DROP POLICY IF EXISTS "event_approvals_insert_reviewer" ON public.event_approvals;
CREATE POLICY "event_approvals_insert_reviewer"
  ON public.event_approvals FOR INSERT TO authenticated
  WITH CHECK (
    reviewer_id = auth.uid()
    AND (
      public.has_college_permission(college_id, 'event.approve')
      OR EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.college_id = event_approvals.college_id
          AND e.id = event_approvals.event_id
          AND e.department_id IS NOT NULL
          AND public.has_college_permission(event_approvals.college_id, 'event.approve', 'department', e.department_id)
      )
    )
  );

DROP POLICY IF EXISTS "event_certificates_select_own_or_staff" ON public.event_certificates;
CREATE POLICY "event_certificates_select_own_or_staff"
  ON public.event_certificates FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      user_id = auth.uid()
      OR public.has_college_permission(college_id, 'event.checkin')
      OR public.has_college_permission(college_id, 'event.approve')
      OR EXISTS (
        SELECT 1
        FROM public.events e
        WHERE e.college_id = event_certificates.college_id
          AND e.id = event_certificates.event_id
          AND (
            (e.club_id IS NOT NULL AND public.has_college_permission(event_certificates.college_id, 'event.checkin', 'club', e.club_id))
            OR (e.department_id IS NOT NULL AND public.has_college_permission(event_certificates.college_id, 'event.approve', 'department', e.department_id))
          )
      )
    )
  );

DROP POLICY IF EXISTS "event_certificates_insert_staff" ON public.event_certificates;
CREATE POLICY "event_certificates_insert_staff"
  ON public.event_certificates FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND issued_by = auth.uid()
    AND (
      public.has_college_permission(college_id, 'event.checkin')
      OR public.has_college_permission(college_id, 'event.approve')
      OR EXISTS (
        SELECT 1
        FROM public.events e
        WHERE e.college_id = event_certificates.college_id
          AND e.id = event_certificates.event_id
          AND (
            (e.club_id IS NOT NULL AND public.has_college_permission(event_certificates.college_id, 'event.checkin', 'club', e.club_id))
            OR (e.department_id IS NOT NULL AND public.has_college_permission(event_certificates.college_id, 'event.approve', 'department', e.department_id))
          )
      )
    )
  );

DROP POLICY IF EXISTS "event_certificates_update_staff" ON public.event_certificates;
CREATE POLICY "event_certificates_update_staff"
  ON public.event_certificates FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'event.checkin')
      OR public.has_college_permission(college_id, 'event.approve')
      OR EXISTS (
        SELECT 1
        FROM public.events e
        WHERE e.college_id = event_certificates.college_id
          AND e.id = event_certificates.event_id
          AND (
            (e.club_id IS NOT NULL AND public.has_college_permission(event_certificates.college_id, 'event.checkin', 'club', e.club_id))
            OR (e.department_id IS NOT NULL AND public.has_college_permission(event_certificates.college_id, 'event.approve', 'department', e.department_id))
          )
      )
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'event.checkin')
      OR public.has_college_permission(college_id, 'event.approve')
      OR EXISTS (
        SELECT 1
        FROM public.events e
        WHERE e.college_id = event_certificates.college_id
          AND e.id = event_certificates.event_id
          AND (
            (e.club_id IS NOT NULL AND public.has_college_permission(event_certificates.college_id, 'event.checkin', 'club', e.club_id))
            OR (e.department_id IS NOT NULL AND public.has_college_permission(event_certificates.college_id, 'event.approve', 'department', e.department_id))
          )
      )
    )
  );

-- ============================================================================
-- 6. Social, Opportunities & Team Finder RLS Hardening (P0-4)
-- ============================================================================
DROP POLICY IF EXISTS "posts_update_author_or_moderator" ON public.posts;
CREATE POLICY "posts_update_author_or_moderator"
  ON public.posts FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      (author_id = auth.uid() AND status = 'published')
      OR public.has_college_permission(college_id, 'social.moderate')
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      (author_id = auth.uid() AND status IN ('published', 'deleted'))
      OR public.has_college_permission(college_id, 'social.moderate')
    )
  );

DROP POLICY IF EXISTS "comments_select_via_post" ON public.comments;
CREATE POLICY "comments_select_via_post"
  ON public.comments FOR SELECT TO authenticated
  USING (
    public.can_view_social_post(college_id, post_id)
    AND NOT public.is_blocked_between(college_id, auth.uid(), author_id)
    AND (
      status = 'visible'
      OR author_id = auth.uid()
      OR public.has_college_permission(college_id, 'social.moderate')
    )
  );

DROP POLICY IF EXISTS "comments_update_author_or_moderator" ON public.comments;
CREATE POLICY "comments_update_author_or_moderator"
  ON public.comments FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      (author_id = auth.uid() AND status = 'visible')
      OR public.has_college_permission(college_id, 'social.moderate')
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      (author_id = auth.uid() AND status IN ('visible', 'deleted'))
      OR public.has_college_permission(college_id, 'social.moderate')
    )
  );

DROP POLICY IF EXISTS "follows_update_or_delete_participant" ON public.follows;
CREATE POLICY "follows_update_followed_recipient"
  ON public.follows FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND followed_id = auth.uid()
    AND status = 'pending'
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND followed_id = auth.uid()
    AND status IN ('accepted', 'rejected')
  );

DROP POLICY IF EXISTS "announcements_update_authorized" ON public.announcements;
CREATE POLICY "announcements_update_authorized"
  ON public.announcements FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      created_by = auth.uid()
      OR public.has_college_permission(college_id, 'college.update')
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'college.update')
      OR (
        created_by = auth.uid()
        AND status IN ('draft', 'published')
        AND (
          public.has_college_permission(college_id, 'announcement.create')
          OR (
            department_id IS NOT NULL
            AND public.has_college_permission(college_id, 'announcement.create', 'department', department_id)
          )
        )
      )
    )
  );

-- Lock down cross-tenant opportunity expiration RPC to trusted service_role only
REVOKE ALL ON FUNCTION public.expire_due_opportunities(uuid) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_due_opportunities(uuid) TO service_role;

DROP POLICY IF EXISTS "team_join_requests_update_creator_or_applicant" ON public.team_join_requests;
CREATE POLICY "team_join_requests_update_creator_or_applicant"
  ON public.team_join_requests FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND status = 'pending'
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
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      (applicant_id = auth.uid() AND status = 'withdrawn')
      OR (
        status IN ('accepted', 'rejected')
        AND EXISTS (
          SELECT 1
          FROM public.team_posts tp
          WHERE tp.college_id = team_join_requests.college_id
            AND tp.id = team_join_requests.team_post_id
            AND tp.creator_id = auth.uid()
        )
      )
    )
  );

-- ============================================================================
-- 7. Resource-Scoped Private Storage Read Policy (P0-5)
-- ============================================================================
DROP POLICY IF EXISTS "campus_private_read_active_college_member" ON storage.objects;
CREATE POLICY "campus_private_read_authorized"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'campus-private'
    AND public.try_parse_uuid((storage.foldername(name))[1]) IS NOT NULL
    AND public.is_active_college_member(public.try_parse_uuid((storage.foldername(name))[1]))
    AND (
      (storage.foldername(name))[3] = auth.uid()::text
      OR (storage.foldername(name))[2] = 'college-logos'
      OR (
        (storage.foldername(name))[2] = 'avatars'
        AND public.try_parse_uuid((storage.foldername(name))[3]) IS NOT NULL
        AND NOT public.is_blocked_between(
          public.try_parse_uuid((storage.foldername(name))[1]),
          auth.uid(),
          public.try_parse_uuid((storage.foldername(name))[3])
        )
      )
      OR (
        (storage.foldername(name))[2] = 'attachments'
        AND (
          public.has_college_permission(public.try_parse_uuid((storage.foldername(name))[1]), 'social.moderate')
          OR EXISTS (
            SELECT 1
            FROM public.post_media pm
            WHERE pm.college_id = public.try_parse_uuid((storage.foldername(name))[1])
              AND pm.object_path = storage.objects.name
              AND public.can_view_social_post(pm.college_id, pm.post_id)
          )
        )
      )
    )
  );
