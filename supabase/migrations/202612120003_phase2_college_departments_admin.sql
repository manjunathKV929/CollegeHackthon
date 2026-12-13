-- Phase 2: College Administration, Departments, Academic Terms, and Scoped Audit Policies
-- Forward-only migration building on Phase 1 tenant foundation.

-- ============================================================================
-- 1. Departments & Academic Terms
-- ============================================================================
CREATE TABLE public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  head_user_id uuid,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, slug),
  UNIQUE (college_id, id),
  -- Composite FK ensures any assigned department head belongs to the same college
  CONSTRAINT departments_head_same_tenant_fk
    FOREIGN KEY (college_id, head_user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE RESTRICT
);

CREATE TRIGGER departments_set_updated_at
  BEFORE UPDATE ON public.departments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX departments_college_status_idx
  ON public.departments (college_id, status);

-- Link college_memberships.department_id to same-tenant departments
ALTER TABLE public.college_memberships
  ADD CONSTRAINT college_memberships_department_same_tenant_fk
  FOREIGN KEY (college_id, department_id)
  REFERENCES public.departments (college_id, id)
  ON DELETE RESTRICT;

CREATE TABLE public.academic_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  status text NOT NULL DEFAULT 'upcoming'
    CHECK (status IN ('upcoming', 'active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on > starts_on),
  UNIQUE (college_id, name)
);

CREATE TRIGGER academic_terms_set_updated_at
  BEFORE UPDATE ON public.academic_terms
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX academic_terms_college_status_idx
  ON public.academic_terms (college_id, status);

-- ============================================================================
-- 2. Additional Helper & Profile Visibility for College Membership Admins
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_can_view_applicant_profile(target_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.college_memberships cm_target
    WHERE cm_target.user_id = target_user_id
      AND public.has_college_permission(cm_target.college_id, 'college.membership.read')
  );
$$;

REVOKE ALL ON FUNCTION public.admin_can_view_applicant_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_can_view_applicant_profile(uuid) TO authenticated;

CREATE POLICY "profiles_select_college_membership_admin"
  ON public.profiles FOR SELECT TO authenticated
  USING (public.admin_can_view_applicant_profile(id));

-- ============================================================================
-- 3. Row Level Security for Departments & Academic Terms
-- ============================================================================
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_terms ENABLE ROW LEVEL SECURITY;

CREATE POLICY "departments_select_active_member"
  ON public.departments FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    OR public.is_platform_operator()
  );

CREATE POLICY "departments_insert_manager"
  ON public.departments FOR INSERT TO authenticated
  WITH CHECK (
    public.has_college_permission(college_id, 'department.manage')
  );

CREATE POLICY "departments_update_manager"
  ON public.departments FOR UPDATE TO authenticated
  USING (
    public.has_college_permission(college_id, 'department.manage')
  )
  WITH CHECK (
    public.has_college_permission(college_id, 'department.manage')
  );

CREATE POLICY "academic_terms_select_active_member"
  ON public.academic_terms FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    OR public.is_platform_operator()
  );

CREATE POLICY "academic_terms_manage_college_admin"
  ON public.academic_terms FOR ALL TO authenticated
  USING (
    public.has_college_permission(college_id, 'college.update')
  )
  WITH CHECK (
    public.has_college_permission(college_id, 'college.update')
  );
