-- Remediation Phase 5: Backend Correctness Gaps
-- Forward-only migration building on Phases 1-4 + Remediation Phases 2-4.
-- 1) Waitlist promotion capacity guard in cancel_event_registration
-- 2) Team Finder max_team_size enforcement via decide_team_join_request RPC
-- 3) privacy.deletion.decide permission seed for college admins

-- ============================================================================
-- 1. Waitlist capacity guard: only promote when a seat is actually free
-- ============================================================================
CREATE OR REPLACE FUNCTION public.cancel_event_registration(
  target_college_id uuid,
  target_event_id uuid,
  promoted_code_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_event public.events%ROWTYPE;
  v_reg_id uuid;
  v_wait_id uuid;
  v_next_wait public.event_waitlist%ROWTYPE;
  v_promoted_reg_id uuid;
  v_promoted_user_id uuid;
  v_active_count integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF NOT public.is_active_college_member(target_college_id) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT *
  INTO v_event
  FROM public.events
  WHERE college_id = target_college_id
    AND id = target_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  UPDATE public.event_registrations
  SET status = 'cancelled', cancelled_at = now()
  WHERE college_id = target_college_id
    AND event_id = target_event_id
    AND user_id = v_user_id
    AND status = 'registered'
  RETURNING id INTO v_reg_id;

  IF v_reg_id IS NOT NULL THEN
    -- Capacity guard: promote from the waitlist only when a seat is free.
    -- (Capacity may have been reduced below the active count after people waitlisted.)
    SELECT count(*)::integer
    INTO v_active_count
    FROM public.event_registrations
    WHERE college_id = target_college_id
      AND event_id = target_event_id
      AND status = 'registered';

    IF v_event.capacity IS NULL OR v_active_count < v_event.capacity THEN
      SELECT *
      INTO v_next_wait
      FROM public.event_waitlist
      WHERE college_id = target_college_id
        AND event_id = target_event_id
        AND status = 'waiting'
      ORDER BY position ASC, created_at ASC
      LIMIT 1
      FOR UPDATE;

      IF FOUND THEN
        UPDATE public.event_waitlist
        SET status = 'promoted'
        WHERE id = v_next_wait.id;

        INSERT INTO public.event_registrations (
          college_id,
          event_id,
          user_id,
          status,
          registration_code_hash
        )
        VALUES (
          target_college_id,
          target_event_id,
          v_next_wait.user_id,
          'registered',
          promoted_code_hash
        )
        RETURNING id INTO v_promoted_reg_id;

        v_promoted_user_id := v_next_wait.user_id;
      END IF;
    END IF;

    RETURN jsonb_build_object(
      'outcome', 'cancelled_registration',
      'promotedUserId', v_promoted_user_id,
      'promotedRegistrationId', v_promoted_reg_id
    );
  END IF;

  UPDATE public.event_waitlist
  SET status = 'cancelled'
  WHERE college_id = target_college_id
    AND event_id = target_event_id
    AND user_id = v_user_id
    AND status = 'waiting'
  RETURNING id INTO v_wait_id;

  IF v_wait_id IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'cancelled_waitlist');
  END IF;

  RAISE EXCEPTION 'REGISTRATION_NOT_FOUND';
END;
$$;

-- ============================================================================
-- 2. Team Finder: atomic join-request decision with max_team_size enforcement
-- ============================================================================
CREATE OR REPLACE FUNCTION public.decide_team_join_request(
  target_college_id uuid,
  target_team_post_id uuid,
  target_join_request_id uuid,
  target_decision text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_post public.team_posts%ROWTYPE;
  v_request public.team_join_requests%ROWTYPE;
  v_accepted_count integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF target_decision NOT IN ('accepted', 'rejected') THEN
    RAISE EXCEPTION 'INVALID_DECISION';
  END IF;

  -- Row lock serializes concurrent decisions so capacity checks stay race-safe.
  SELECT *
  INTO v_post
  FROM public.team_posts
  WHERE college_id = target_college_id
    AND id = target_team_post_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  IF v_post.creator_id <> v_user_id THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT *
  INTO v_request
  FROM public.team_join_requests
  WHERE college_id = target_college_id
    AND team_post_id = target_team_post_id
    AND id = target_join_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  -- Idempotent: already-decided requests return their current state.
  IF v_request.status <> 'pending' THEN
    RETURN jsonb_build_object('id', v_request.id, 'status', v_request.status);
  END IF;

  IF target_decision = 'accepted' THEN
    SELECT count(*)::integer
    INTO v_accepted_count
    FROM public.team_join_requests
    WHERE college_id = target_college_id
      AND team_post_id = target_team_post_id
      AND status = 'accepted';

    -- Team size = creator (1) + accepted members + this applicant.
    IF v_accepted_count + 2 > v_post.max_team_size THEN
      RAISE EXCEPTION 'TEAM_FULL';
    END IF;
  END IF;

  UPDATE public.team_join_requests
  SET status = target_decision,
      decided_by = v_user_id,
      decided_at = now()
  WHERE id = v_request.id;

  RETURN jsonb_build_object('id', v_request.id, 'status', target_decision);
END;
$$;

REVOKE ALL ON FUNCTION public.decide_team_join_request(uuid, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.decide_team_join_request(uuid, uuid, uuid, text) TO authenticated;

-- ============================================================================
-- 3. Seed privacy.deletion.decide permission for college admins
-- ============================================================================
INSERT INTO public.permissions (permission_key, description)
VALUES ('privacy.deletion.decide', 'Review and fulfill account deletion requests')
ON CONFLICT (permission_key) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.permission_key = 'privacy.deletion.decide'
WHERE r.college_id IS NULL
  AND r.scope_type = 'college'
  AND r.name = 'college_admin'
  AND NOT EXISTS (
    SELECT 1
    FROM public.role_permissions existing
    WHERE existing.role_id = r.id
      AND existing.permission_id = p.id
  );
