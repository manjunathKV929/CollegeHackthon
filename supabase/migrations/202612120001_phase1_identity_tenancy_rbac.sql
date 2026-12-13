-- Phase 1: Identity, Multi-Tenant Foundation, Scoped RBAC, RLS, and Audit Logs
-- Conventions: UUID PKs, UTC timestamptz, non-null college_id on tenant-owned tables,
-- composite foreign keys for tenant integrity, and RLS on every table.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. Utility trigger for updated_at
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. Platform & Tenancy Tables
-- ============================================================================
CREATE TABLE public.colleges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 160),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  official_website text,
  address text,
  logo_path text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'verified', 'suspended', 'rejected')),
  signup_policy text NOT NULL DEFAULT 'invitation_only'
    CHECK (signup_policy IN ('invitation_only', 'verified_domain', 'both')),
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER colleges_set_updated_at
  BEFORE UPDATE ON public.colleges
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.college_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  domain text NOT NULL
    CHECK (domain = lower(btrim(domain)) AND domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  verification_token_hash text,
  verified_at timestamptz,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'verified', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, domain)
);

-- Prevent another tenant from verifying an already verified institutional domain
CREATE UNIQUE INDEX college_domains_verified_unique_idx
  ON public.college_domains (domain)
  WHERE status = 'verified';

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '' CHECK (char_length(display_name) <= 120),
  avatar_path text,
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 500),
  skills text[] NOT NULL DEFAULT '{}',
  interests text[] NOT NULL DEFAULT '{}',
  portfolio_url text,
  linkedin_url text,
  github_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.platform_operators (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.college_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  membership_type text NOT NULL
    CHECK (membership_type IN ('student', 'faculty', 'staff', 'admin')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'suspended', 'revoked', 'rejected')),
  student_number_hash text,
  department_id uuid,
  program text,
  academic_year text,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, user_id),
  UNIQUE (college_id, id)
);

CREATE TRIGGER college_memberships_set_updated_at
  BEFORE UPDATE ON public.college_memberships
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX college_memberships_college_status_idx
  ON public.college_memberships (college_id, status);
CREATE INDEX college_memberships_user_status_idx
  ON public.college_memberships (user_id, status);

CREATE TABLE public.invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  email_normalized text NOT NULL
    CHECK (email_normalized = lower(btrim(email_normalized))),
  intended_role text NOT NULL,
  membership_type text NOT NULL DEFAULT 'student'
    CHECK (membership_type IN ('student', 'faculty', 'staff', 'admin')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX invitations_college_email_idx
  ON public.invitations (college_id, email_normalized);

-- ============================================================================
-- 3. Scoped RBAC Tables
-- ============================================================================
CREATE TABLE public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid REFERENCES public.colleges(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name ~ '^[a-z][a-z0-9_]{1,63}$'),
  scope_type text NOT NULL
    CHECK (scope_type IN ('platform', 'college', 'department', 'club', 'event')),
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (college_id, name, scope_type)
);

CREATE TABLE public.permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  permission_key text NOT NULL UNIQUE CHECK (permission_key ~ '^[a-z][a-z0-9_.]{2,80}$'),
  description text NOT NULL
);

CREATE TABLE public.role_permissions (
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE public.user_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  scope_type text NOT NULL
    CHECK (scope_type IN ('college', 'department', 'club', 'event')),
  scope_id uuid,
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_role_assignments_member_same_tenant_fk
    FOREIGN KEY (college_id, user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX user_role_assignments_active_unique_idx
  ON public.user_role_assignments (
    college_id,
    user_id,
    role_id,
    scope_type,
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE revoked_at IS NULL;

CREATE INDEX user_role_assignments_lookup_idx
  ON public.user_role_assignments (college_id, user_id)
  WHERE revoked_at IS NULL;

-- ============================================================================
-- 4. Governance / Audit Logs
-- ============================================================================
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid REFERENCES public.colleges(id) ON DELETE SET NULL,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  request_id text,
  metadata_safe jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_logs_college_created_idx
  ON public.audit_logs (college_id, created_at DESC);

-- ============================================================================
-- 5. Seed Baseline Permissions & System Roles
-- ============================================================================
INSERT INTO public.permissions (permission_key, description) VALUES
  ('platform.college.verify', 'Review and verify or suspend institutions'),
  ('college.read', 'View college profile and settings'),
  ('college.update', 'Update college profile and signup policy'),
  ('college.domain.manage', 'Manage and verify institutional email domains'),
  ('college.membership.read', 'View college membership requests and roster'),
  ('college.membership.decide', 'Approve, reject, suspend, or reactivate college memberships'),
  ('college.invitation.create', 'Create institutional member invitations'),
  ('college.role.assign', 'Grant or revoke scoped roles within the college'),
  ('college.audit.read', 'Read college-scoped audit logs'),
  ('department.read', 'View departments'),
  ('department.manage', 'Create, update, and archive departments'),
  ('club.read', 'View approved clubs'),
  ('club.propose', 'Propose a new club'),
  ('club.approve', 'Approve or reject club proposals'),
  ('club.update', 'Update assigned club settings'),
  ('club.member.manage', 'Approve or manage club memberships'),
  ('event.read', 'View published campus events'),
  ('event.create', 'Create draft events'),
  ('event.approve', 'Approve or reject event submissions'),
  ('event.publish', 'Publish approved events'),
  ('event.register', 'Register for campus events'),
  ('event.checkin', 'Check in event attendees'),
  ('social.post.read', 'Read campus feed posts'),
  ('social.post.create', 'Create campus feed posts'),
  ('social.comment.create', 'Comment on campus posts'),
  ('social.moderate', 'Review reports and moderate campus content'),
  ('opportunity.read', 'View verified opportunities and announcements'),
  ('opportunity.create', 'Create faculty announcements and external opportunities'),
  ('opportunity.approve', 'Approve or reject external opportunity posts'),
  ('announcement.read', 'Read college announcements'),
  ('announcement.create', 'Create college/department announcements')
ON CONFLICT (permission_key) DO NOTHING;

INSERT INTO public.roles (college_id, name, scope_type, is_system) VALUES
  (NULL, 'college_admin', 'college', true),
  (NULL, 'department_head', 'department', true),
  (NULL, 'faculty', 'college', true),
  (NULL, 'club_president', 'club', true),
  (NULL, 'club_officer', 'club', true),
  (NULL, 'student', 'college', true)
ON CONFLICT DO NOTHING;

-- Map permissions to system roles
WITH rp_map (role_name, scope_type, permission_key) AS (
  VALUES
    -- college_admin
    ('college_admin', 'college', 'college.read'),
    ('college_admin', 'college', 'college.update'),
    ('college_admin', 'college', 'college.domain.manage'),
    ('college_admin', 'college', 'college.membership.read'),
    ('college_admin', 'college', 'college.membership.decide'),
    ('college_admin', 'college', 'college.invitation.create'),
    ('college_admin', 'college', 'college.role.assign'),
    ('college_admin', 'college', 'college.audit.read'),
    ('college_admin', 'college', 'department.read'),
    ('college_admin', 'college', 'department.manage'),
    ('college_admin', 'college', 'club.read'),
    ('college_admin', 'college', 'club.propose'),
    ('college_admin', 'college', 'club.approve'),
    ('college_admin', 'college', 'club.update'),
    ('college_admin', 'college', 'club.member.manage'),
    ('college_admin', 'college', 'event.read'),
    ('college_admin', 'college', 'event.create'),
    ('college_admin', 'college', 'event.approve'),
    ('college_admin', 'college', 'event.publish'),
    ('college_admin', 'college', 'event.checkin'),
    ('college_admin', 'college', 'social.post.read'),
    ('college_admin', 'college', 'social.post.create'),
    ('college_admin', 'college', 'social.comment.create'),
    ('college_admin', 'college', 'social.moderate'),
    ('college_admin', 'college', 'opportunity.read'),
    ('college_admin', 'college', 'opportunity.create'),
    ('college_admin', 'college', 'opportunity.approve'),
    ('college_admin', 'college', 'announcement.read'),
    ('college_admin', 'college', 'announcement.create'),
    -- department_head
    ('department_head', 'department', 'college.read'),
    ('department_head', 'department', 'department.read'),
    ('department_head', 'department', 'club.read'),
    ('department_head', 'department', 'club.approve'),
    ('department_head', 'department', 'event.read'),
    ('department_head', 'department', 'event.approve'),
    ('department_head', 'department', 'social.post.read'),
    ('department_head', 'department', 'opportunity.read'),
    ('department_head', 'department', 'opportunity.create'),
    ('department_head', 'department', 'opportunity.approve'),
    ('department_head', 'department', 'announcement.read'),
    ('department_head', 'department', 'announcement.create'),
    -- faculty
    ('faculty', 'college', 'college.read'),
    ('faculty', 'college', 'department.read'),
    ('faculty', 'college', 'club.read'),
    ('faculty', 'college', 'event.read'),
    ('faculty', 'college', 'event.create'),
    ('faculty', 'college', 'event.approve'),
    ('faculty', 'college', 'event.checkin'),
    ('faculty', 'college', 'social.post.read'),
    ('faculty', 'college', 'social.post.create'),
    ('faculty', 'college', 'social.comment.create'),
    ('faculty', 'college', 'opportunity.read'),
    ('faculty', 'college', 'opportunity.create'),
    ('faculty', 'college', 'announcement.read'),
    ('faculty', 'college', 'announcement.create'),
    -- club_president
    ('club_president', 'club', 'club.read'),
    ('club_president', 'club', 'club.update'),
    ('club_president', 'club', 'club.member.manage'),
    ('club_president', 'club', 'event.read'),
    ('club_president', 'club', 'event.create'),
    ('club_president', 'club', 'event.publish'),
    ('club_president', 'club', 'event.checkin'),
    -- club_officer
    ('club_officer', 'club', 'club.read'),
    ('club_officer', 'club', 'club.member.manage'),
    ('club_officer', 'club', 'event.read'),
    ('club_officer', 'club', 'event.create'),
    ('club_officer', 'club', 'event.checkin'),
    -- student
    ('student', 'college', 'college.read'),
    ('student', 'college', 'department.read'),
    ('student', 'college', 'club.read'),
    ('student', 'college', 'club.propose'),
    ('student', 'college', 'event.read'),
    ('student', 'college', 'event.register'),
    ('student', 'college', 'social.post.read'),
    ('student', 'college', 'social.post.create'),
    ('student', 'college', 'social.comment.create'),
    ('student', 'college', 'opportunity.read'),
    ('student', 'college', 'announcement.read')
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM rp_map m
JOIN public.roles r ON r.college_id IS NULL AND r.name = m.role_name AND r.scope_type = m.scope_type
JOIN public.permissions p ON p.permission_key = m.permission_key
ON CONFLICT DO NOTHING;

-- ============================================================================
-- 6. Hardened RLS Helper Functions (SECURITY DEFINER, fixed search_path)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_platform_operator()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_operators po
    WHERE po.user_id = auth.uid()
      AND po.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_college_member(target_college_id uuid)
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
    WHERE cm.college_id = target_college_id
      AND cm.user_id = auth.uid()
      AND cm.status = 'active'
      AND c.status = 'verified'
  );
$$;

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
        target_scope_type IS NULL
        OR ura.scope_type = 'college'
        OR (
          ura.scope_type = target_scope_type
          AND (target_scope_id IS NULL OR ura.scope_id = target_scope_id)
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.shares_active_college(target_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.college_memberships cm_self
    JOIN public.college_memberships cm_target
      ON cm_target.college_id = cm_self.college_id
    JOIN public.colleges c ON c.id = cm_self.college_id
    WHERE cm_self.user_id = auth.uid()
      AND cm_self.status = 'active'
      AND cm_target.user_id = target_user_id
      AND cm_target.status = 'active'
      AND c.status = 'verified'
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_operator() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_active_college_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_college_permission(uuid, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.shares_active_college(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_platform_operator() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_college_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_college_permission(uuid, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.shares_active_college(uuid) TO authenticated;

-- Auto-create profile row when auth user is created
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(btrim(NEW.raw_user_meta_data ->> 'display_name'), ''),
      NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
      'Campus Member'
    )
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ============================================================================
-- 7. Row Level Security Policies (Deny by default)
-- ============================================================================
ALTER TABLE public.colleges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.college_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.college_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_role_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- colleges:
-- Verified colleges may be read by active members of that college, creators of pending applications, or platform operators.
-- Note: Public verified college directory lookup for onboarding goes through controlled server APIs, not unrestricted table SELECT.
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
    )
  );

CREATE POLICY "colleges_insert_applicant"
  ON public.colleges FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND status = 'pending'
    AND verified_by IS NULL
    AND verified_at IS NULL
  );

CREATE POLICY "colleges_update_admin_or_operator"
  ON public.colleges FOR UPDATE TO authenticated
  USING (
    public.is_platform_operator()
    OR public.has_college_permission(id, 'college.update')
  )
  WITH CHECK (
    public.is_platform_operator()
    OR (
      public.has_college_permission(id, 'college.update')
      AND status = 'verified'
    )
  );

-- college_domains:
CREATE POLICY "college_domains_select_member_or_operator"
  ON public.college_domains FOR SELECT TO authenticated
  USING (
    public.is_platform_operator()
    OR public.is_active_college_member(college_id)
    OR EXISTS (
      SELECT 1 FROM public.colleges c
      WHERE c.id = college_domains.college_id
        AND c.created_by = auth.uid()
    )
  );

CREATE POLICY "college_domains_manage_admin_or_operator"
  ON public.college_domains FOR ALL TO authenticated
  USING (
    public.is_platform_operator()
    OR public.has_college_permission(college_id, 'college.domain.manage')
  )
  WITH CHECK (
    public.is_platform_operator()
    OR public.has_college_permission(college_id, 'college.domain.manage')
  );

-- profiles:
CREATE POLICY "profiles_select_self_or_same_active_college"
  ON public.profiles FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.shares_active_college(id)
  );

CREATE POLICY "profiles_insert_self"
  ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());

CREATE POLICY "profiles_update_self"
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- platform_operators:
CREATE POLICY "platform_operators_select_self"
  ON public.platform_operators FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- college_memberships:
CREATE POLICY "college_memberships_select_own_or_admin"
  ON public.college_memberships FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_college_permission(college_id, 'college.membership.read')
    OR public.is_platform_operator()
  );

CREATE POLICY "college_memberships_insert_pending_self"
  ON public.college_memberships FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
    AND approved_by IS NULL
    AND approved_at IS NULL
    AND membership_type IN ('student', 'faculty')
    AND EXISTS (
      SELECT 1 FROM public.colleges c
      WHERE c.id = college_id
        AND c.status = 'verified'
    )
  );

CREATE POLICY "college_memberships_update_admin"
  ON public.college_memberships FOR UPDATE TO authenticated
  USING (
    public.has_college_permission(college_id, 'college.membership.decide')
    OR public.is_platform_operator()
  )
  WITH CHECK (
    public.has_college_permission(college_id, 'college.membership.decide')
    OR public.is_platform_operator()
  );

-- invitations:
CREATE POLICY "invitations_select_admin"
  ON public.invitations FOR SELECT TO authenticated
  USING (
    public.has_college_permission(college_id, 'college.invitation.create')
    OR public.is_platform_operator()
  );

CREATE POLICY "invitations_insert_admin"
  ON public.invitations FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND public.has_college_permission(college_id, 'college.invitation.create')
  );

-- roles, permissions, role_permissions:
CREATE POLICY "roles_select_system_or_tenant_member"
  ON public.roles FOR SELECT TO authenticated
  USING (
    college_id IS NULL
    OR public.is_active_college_member(college_id)
  );

CREATE POLICY "permissions_select_authenticated"
  ON public.permissions FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "role_permissions_select_authenticated"
  ON public.role_permissions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND (r.college_id IS NULL OR public.is_active_college_member(r.college_id))
    )
  );

-- user_role_assignments:
CREATE POLICY "user_role_assignments_select_own_or_admin"
  ON public.user_role_assignments FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_college_permission(college_id, 'college.role.assign')
  );

CREATE POLICY "user_role_assignments_manage_admin"
  ON public.user_role_assignments FOR ALL TO authenticated
  USING (
    public.has_college_permission(college_id, 'college.role.assign')
  )
  WITH CHECK (
    public.has_college_permission(college_id, 'college.role.assign')
  );

-- audit_logs: append-only for authenticated inserts within authorized paths; no UPDATE/DELETE policies.
CREATE POLICY "audit_logs_select_admin_or_operator"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (
    public.is_platform_operator()
    OR (
      college_id IS NOT NULL
      AND public.has_college_permission(college_id, 'college.audit.read')
    )
  );

CREATE POLICY "audit_logs_insert_authenticated_actor"
  ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (
    actor_id = auth.uid()
    AND (
      college_id IS NULL
      OR public.is_active_college_member(college_id)
      OR EXISTS (
        SELECT 1 FROM public.colleges c
        WHERE c.id = college_id AND c.created_by = auth.uid()
      )
    )
  );
