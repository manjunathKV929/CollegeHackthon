-- Phase 7: Pilot Readiness — Privacy Export & Account Deletion Workflows
-- Forward-only migration building on Phases 1–6 tenant isolation.

CREATE TABLE public.data_export_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'completed', 'failed')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT data_export_member_same_tenant_fk
    FOREIGN KEY (college_id, user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX data_export_requests_user_idx
  ON public.data_export_requests (college_id, user_id, requested_at DESC);

CREATE TABLE public.deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 500),
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'approved', 'completed', 'cancelled')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT deletion_member_same_tenant_fk
    FOREIGN KEY (college_id, user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX deletion_requests_active_unique_idx
  ON public.deletion_requests (college_id, user_id)
  WHERE status IN ('pending_review', 'approved');

ALTER TABLE public.data_export_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deletion_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "data_export_requests_own_only"
  ON public.data_export_requests FOR ALL TO authenticated
  USING (
    user_id = auth.uid()
    AND public.is_active_college_member(college_id)
  )
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_active_college_member(college_id)
  );

CREATE POLICY "deletion_requests_select_own_or_admin"
  ON public.deletion_requests FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      user_id = auth.uid()
      OR public.has_college_permission(college_id, 'college.membership.decide')
    )
  );

CREATE POLICY "deletion_requests_insert_own"
  ON public.deletion_requests FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending_review'
    AND completed_at IS NULL
    AND public.is_active_college_member(college_id)
  );

CREATE POLICY "deletion_requests_update_own_cancel_or_admin"
  ON public.deletion_requests FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      user_id = auth.uid()
      OR public.has_college_permission(college_id, 'college.membership.decide')
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      (user_id = auth.uid() AND status = 'cancelled')
      OR public.has_college_permission(college_id, 'college.membership.decide')
    )
  );
