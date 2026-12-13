-- Phase 3: Club Management, Memberships, Scoped Club Roles, and Leadership History
-- Forward-only migration building on Phases 1–2 tenant & department isolation.

-- ============================================================================
-- 1. Clubs & Club Lifecycle Tables
-- ============================================================================
CREATE TABLE public.clubs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  department_id uuid,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  logo_path text,
  cover_path text,
  links_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'changes_requested', 'approved', 'rejected', 'archived')),
  membership_policy text NOT NULL DEFAULT 'approval_required'
    CHECK (membership_policy IN ('open', 'approval_required', 'invite_only')),
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, slug),
  UNIQUE (college_id, id),
  CONSTRAINT clubs_department_same_tenant_fk
    FOREIGN KEY (college_id, department_id)
    REFERENCES public.departments (college_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT clubs_creator_same_tenant_fk
    FOREIGN KEY (college_id, created_by)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE RESTRICT
);

CREATE TRIGGER clubs_set_updated_at
  BEFORE UPDATE ON public.clubs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX clubs_college_status_idx ON public.clubs (college_id, status);
CREATE INDEX clubs_college_created_idx ON public.clubs (college_id, created_at DESC, id DESC);

CREATE TABLE public.club_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  club_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'rejected', 'left', 'suspended')),
  joined_at timestamptz,
  left_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, club_id, user_id),
  CONSTRAINT club_memberships_club_same_tenant_fk
    FOREIGN KEY (college_id, club_id)
    REFERENCES public.clubs (college_id, id)
    ON DELETE CASCADE,
  CONSTRAINT club_memberships_member_same_tenant_fk
    FOREIGN KEY (college_id, user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE TRIGGER club_memberships_set_updated_at
  BEFORE UPDATE ON public.club_memberships
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX club_memberships_lookup_idx
  ON public.club_memberships (college_id, club_id, user_id);
CREATE INDEX club_memberships_status_idx
  ON public.club_memberships (college_id, club_id, status);

CREATE TABLE public.club_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  club_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role_key text NOT NULL
    CHECK (role_key IN ('president', 'vice_president', 'officer', 'coordinator')),
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT club_role_assignments_member_same_club_fk
    FOREIGN KEY (college_id, club_id, user_id)
    REFERENCES public.club_memberships (college_id, club_id, user_id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX club_role_assignments_active_unique_idx
  ON public.club_role_assignments (college_id, club_id, user_id, role_key)
  WHERE revoked_at IS NULL;

CREATE TABLE public.club_leadership_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  club_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 80),
  starts_on date NOT NULL DEFAULT CURRENT_DATE,
  ends_on date,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT club_leadership_club_same_tenant_fk
    FOREIGN KEY (college_id, club_id)
    REFERENCES public.clubs (college_id, id)
    ON DELETE CASCADE,
  CONSTRAINT club_leadership_member_same_tenant_fk
    FOREIGN KEY (college_id, user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX club_leadership_history_club_idx
  ON public.club_leadership_history (college_id, club_id, starts_on DESC);

-- ============================================================================
-- 2. Club Helper Functions & Row Level Security
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_active_club_member(
  target_college_id uuid,
  target_club_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.club_memberships cm
    JOIN public.clubs cl ON cl.college_id = cm.college_id AND cl.id = cm.club_id
    WHERE cm.college_id = target_college_id
      AND cm.club_id = target_club_id
      AND cm.user_id = auth.uid()
      AND cm.status = 'active'
      AND cl.status = 'approved'
      AND public.is_active_college_member(target_college_id)
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_club_member(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_club_member(uuid, uuid) TO authenticated;

ALTER TABLE public.clubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_role_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_leadership_history ENABLE ROW LEVEL SECURITY;

-- clubs:
CREATE POLICY "clubs_select_tenant_scoped"
  ON public.clubs FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      status = 'approved'
      OR created_by = auth.uid()
      OR public.has_college_permission(college_id, 'club.approve')
      OR public.has_college_permission(college_id, 'club.update', 'club', id)
    )
  );

CREATE POLICY "clubs_insert_proposer"
  ON public.clubs FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND status IN ('draft', 'pending_approval')
    AND approved_by IS NULL
    AND approved_at IS NULL
    AND public.has_college_permission(college_id, 'club.propose')
  );

CREATE POLICY "clubs_update_authorized"
  ON public.clubs FOR UPDATE TO authenticated
  USING (
    public.has_college_permission(college_id, 'club.approve')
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

-- club_memberships:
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

CREATE POLICY "club_memberships_insert_self_or_manager"
  ON public.club_memberships FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      (
        user_id = auth.uid()
        AND EXISTS (
          SELECT 1 FROM public.clubs cl
          WHERE cl.college_id = club_memberships.college_id
            AND cl.id = club_memberships.club_id
            AND cl.status = 'approved'
            AND (
              (cl.membership_policy = 'open' AND club_memberships.status = 'active')
              OR (cl.membership_policy = 'approval_required' AND club_memberships.status = 'pending')
            )
        )
      )
      OR public.has_college_permission(college_id, 'club.member.manage', 'club', club_id)
      OR public.has_college_permission(college_id, 'club.approve')
    )
  );

CREATE POLICY "club_memberships_update_self_leave_or_manager"
  ON public.club_memberships FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      user_id = auth.uid()
      OR public.has_college_permission(college_id, 'club.member.manage', 'club', club_id)
      OR public.has_college_permission(college_id, 'club.approve')
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      (user_id = auth.uid() AND status IN ('left', 'pending', 'active'))
      OR public.has_college_permission(college_id, 'club.member.manage', 'club', club_id)
      OR public.has_college_permission(college_id, 'club.approve')
    )
  );

-- club_role_assignments:
CREATE POLICY "club_role_assignments_select_member"
  ON public.club_role_assignments FOR SELECT TO authenticated
  USING (public.is_active_college_member(college_id));

CREATE POLICY "club_role_assignments_manage_authorized"
  ON public.club_role_assignments FOR ALL TO authenticated
  USING (
    public.has_college_permission(college_id, 'club.member.manage', 'club', club_id)
    OR public.has_college_permission(college_id, 'club.approve')
  )
  WITH CHECK (
    public.has_college_permission(college_id, 'club.member.manage', 'club', club_id)
    OR public.has_college_permission(college_id, 'club.approve')
  );

-- club_leadership_history:
CREATE POLICY "club_leadership_history_select_member"
  ON public.club_leadership_history FOR SELECT TO authenticated
  USING (public.is_active_college_member(college_id));

CREATE POLICY "club_leadership_history_manage_authorized"
  ON public.club_leadership_history FOR ALL TO authenticated
  USING (
    public.has_college_permission(college_id, 'club.member.manage', 'club', club_id)
    OR public.has_college_permission(college_id, 'club.approve')
  )
  WITH CHECK (
    public.has_college_permission(college_id, 'club.member.manage', 'club', club_id)
    OR public.has_college_permission(college_id, 'club.approve')
  );
