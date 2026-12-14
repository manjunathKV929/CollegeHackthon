-- Remediation Phase 3: Distributed Rate Limiting & Atomic Invitation Acceptance
-- Forward-only migration strengthening auth rate limits and invitation acceptance integrity.

-- ============================================================================
-- 1. Distributed Rate Limiting Bucket Store (service_role only)
-- ============================================================================
CREATE TABLE public.rate_limit_buckets (
  bucket_key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  request_count integer NOT NULL DEFAULT 1 CHECK (request_count >= 0)
);

ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_bucket_key text,
  p_max_requests integer,
  p_window_seconds integer
)
RETURNS TABLE (
  allowed boolean,
  remaining integer,
  retry_after_seconds integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_row public.rate_limit_buckets%ROWTYPE;
  v_window interval := make_interval(secs => GREATEST(1, p_window_seconds));
  v_retry integer;
BEGIN
  INSERT INTO public.rate_limit_buckets AS rl (bucket_key, window_start, request_count)
  VALUES (p_bucket_key, v_now, 1)
  ON CONFLICT (bucket_key) DO UPDATE
  SET
    window_start = CASE
      WHEN rl.window_start + v_window <= v_now THEN v_now
      ELSE rl.window_start
    END,
    request_count = CASE
      WHEN rl.window_start + v_window <= v_now THEN 1
      ELSE rl.request_count + 1
    END
  RETURNING * INTO v_row;

  IF v_row.request_count > p_max_requests THEN
    v_retry := GREATEST(1, CEIL(EXTRACT(EPOCH FROM ((v_row.window_start + v_window) - v_now)))::integer);
    RETURN QUERY SELECT false, 0, v_retry;
    RETURN;
  END IF;

  v_retry := GREATEST(1, CEIL(EXTRACT(EPOCH FROM ((v_row.window_start + v_window) - v_now)))::integer);
  RETURN QUERY SELECT true, GREATEST(0, p_max_requests - v_row.request_count), v_retry;
END;
$$;

REVOKE ALL ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) TO service_role;

-- ============================================================================
-- 2. Atomic College Invitation Acceptance RPC (service_role only)
-- ============================================================================
-- Claims invitation first inside a row-locked transaction and refuses to
-- reactivate suspended or revoked memberships.
CREATE OR REPLACE FUNCTION public.accept_college_invitation(
  p_token_hash text,
  p_user_id uuid,
  p_user_email text
)
RETURNS TABLE (
  college_id uuid,
  membership_status text,
  intended_role text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_inv public.invitations%ROWTYPE;
  v_college_status text;
  v_existing_status text;
  v_role_id uuid;
  v_role_scope text;
BEGIN
  SELECT *
  INTO v_inv
  FROM public.invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVITATION_NOT_FOUND';
  END IF;

  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'INVITATION_ALREADY_ACCEPTED';
  END IF;

  IF v_inv.expires_at <= now() THEN
    RAISE EXCEPTION 'INVITATION_EXPIRED';
  END IF;

  IF p_user_email IS NULL OR lower(btrim(p_user_email)) <> v_inv.email_normalized THEN
    RAISE EXCEPTION 'INVITATION_EMAIL_MISMATCH';
  END IF;

  SELECT c.status
  INTO v_college_status
  FROM public.colleges c
  WHERE c.id = v_inv.college_id;

  IF v_college_status IS NULL OR v_college_status <> 'verified' THEN
    RAISE EXCEPTION 'COLLEGE_NOT_VERIFIED';
  END IF;

  SELECT cm.status
  INTO v_existing_status
  FROM public.college_memberships cm
  WHERE cm.college_id = v_inv.college_id
    AND cm.user_id = p_user_id
  FOR UPDATE;

  IF v_existing_status IN ('suspended', 'revoked') THEN
    RAISE EXCEPTION 'MEMBER_SUSPENDED_OR_REVOKED';
  END IF;

  UPDATE public.invitations
  SET
    accepted_at = now(),
    accepted_by = p_user_id
  WHERE id = v_inv.id
    AND accepted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVITATION_ALREADY_ACCEPTED';
  END IF;

  INSERT INTO public.college_memberships (
    college_id,
    user_id,
    membership_type,
    status,
    approved_by,
    approved_at
  )
  VALUES (
    v_inv.college_id,
    p_user_id,
    v_inv.membership_type,
    'active',
    p_user_id,
    now()
  )
  ON CONFLICT (college_id, user_id) DO UPDATE
  SET
    membership_type = EXCLUDED.membership_type,
    status = 'active',
    approved_by = EXCLUDED.approved_by,
    approved_at = EXCLUDED.approved_at;

  SELECT r.id, r.scope_type
  INTO v_role_id, v_role_scope
  FROM public.roles r
  WHERE r.college_id IS NULL
    AND r.name = v_inv.intended_role
  LIMIT 1;

  IF v_role_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.user_role_assignments ura
      WHERE ura.college_id = v_inv.college_id
        AND ura.user_id = p_user_id
        AND ura.role_id = v_role_id
        AND ura.revoked_at IS NULL
    ) THEN
      INSERT INTO public.user_role_assignments (
        college_id,
        user_id,
        role_id,
        scope_type,
        granted_by
      )
      VALUES (
        v_inv.college_id,
        p_user_id,
        v_role_id,
        CASE WHEN v_role_scope = 'platform' THEN 'college' ELSE v_role_scope END,
        p_user_id
      );
    END IF;
  END IF;

  RETURN QUERY SELECT v_inv.college_id, 'active'::text, v_inv.intended_role;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_college_invitation(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_college_invitation(text, uuid, text) TO service_role;
