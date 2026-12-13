-- Phase 4: Events Lifecycle, Atomic Capacity/Waitlist Registration, QR Check-In, and Feedback
-- Forward-only migration building on Phases 1–3 tenant, department, and club isolation.

-- ============================================================================
-- 1. Events & Event Governance Tables
-- ============================================================================
CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  club_id uuid,
  department_id uuid,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  category text NOT NULL DEFAULT 'general'
    CHECK (category IN ('workshop', 'seminar', 'hackathon', 'cultural', 'sports', 'club_meet', 'general')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  venue text,
  online_url text,
  capacity integer CHECK (capacity IS NULL OR capacity > 0),
  registration_deadline timestamptz,
  eligibility text NOT NULL DEFAULT 'all_members',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'approved', 'rejected', 'changes_requested', 'published', 'completed', 'cancelled')),
  approval_state text NOT NULL DEFAULT 'not_submitted'
    CHECK (approval_state IN ('not_submitted', 'pending', 'approved', 'rejected', 'changes_requested')),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (registration_deadline IS NULL OR registration_deadline <= starts_at),
  UNIQUE (college_id, id),
  CONSTRAINT events_club_same_tenant_fk
    FOREIGN KEY (college_id, club_id)
    REFERENCES public.clubs (college_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT events_department_same_tenant_fk
    FOREIGN KEY (college_id, department_id)
    REFERENCES public.departments (college_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT events_creator_same_tenant_fk
    FOREIGN KEY (college_id, created_by)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE RESTRICT
);

CREATE TRIGGER events_set_updated_at
  BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX events_college_starts_idx ON public.events (college_id, starts_at);
CREATE INDEX events_college_status_idx ON public.events (college_id, status);

CREATE TABLE public.event_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  reviewer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected', 'changes_requested')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_approvals_event_same_tenant_fk
    FOREIGN KEY (college_id, event_id)
    REFERENCES public.events (college_id, id)
    ON DELETE CASCADE
);

CREATE TABLE public.event_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'registered'
    CHECK (status IN ('registered', 'cancelled')),
  registration_code_hash text NOT NULL,
  registered_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  UNIQUE (college_id, id),
  UNIQUE (college_id, event_id, id),
  CONSTRAINT event_registrations_event_same_tenant_fk
    FOREIGN KEY (college_id, event_id)
    REFERENCES public.events (college_id, id)
    ON DELETE CASCADE,
  CONSTRAINT event_registrations_member_same_tenant_fk
    FOREIGN KEY (college_id, user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX event_registrations_active_unique_idx
  ON public.event_registrations (college_id, event_id, user_id)
  WHERE status = 'registered';

CREATE UNIQUE INDEX event_registrations_code_hash_unique_idx
  ON public.event_registrations (college_id, event_id, registration_code_hash);

CREATE INDEX event_registrations_lookup_idx
  ON public.event_registrations (college_id, event_id, user_id);

CREATE TABLE public.event_waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position > 0),
  status text NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'promoted', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_waitlist_event_same_tenant_fk
    FOREIGN KEY (college_id, event_id)
    REFERENCES public.events (college_id, id)
    ON DELETE CASCADE,
  CONSTRAINT event_waitlist_member_same_tenant_fk
    FOREIGN KEY (college_id, user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE TRIGGER event_waitlist_set_updated_at
  BEFORE UPDATE ON public.event_waitlist
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE UNIQUE INDEX event_waitlist_active_unique_idx
  ON public.event_waitlist (college_id, event_id, user_id)
  WHERE status = 'waiting';

CREATE TABLE public.event_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  registration_id uuid NOT NULL,
  checked_in_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  checked_in_at timestamptz NOT NULL DEFAULT now(),
  method text NOT NULL DEFAULT 'qr' CHECK (method IN ('qr', 'manual')),
  UNIQUE (college_id, event_id, registration_id),
  CONSTRAINT event_attendance_registration_same_tenant_fk
    FOREIGN KEY (college_id, event_id, registration_id)
    REFERENCES public.event_registrations (college_id, event_id, id)
    ON DELETE CASCADE
);

CREATE TABLE public.event_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 1000),
  status text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, event_id, user_id),
  CONSTRAINT event_feedback_event_same_tenant_fk
    FOREIGN KEY (college_id, event_id)
    REFERENCES public.events (college_id, id)
    ON DELETE CASCADE
);

-- ============================================================================
-- 2. Atomic Transactional Functions (Capacity/Waitlist & Anti-Replay Check-In)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.register_for_event(
  target_college_id uuid,
  target_event_id uuid,
  target_code_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_event public.events%ROWTYPE;
  v_existing_reg_id uuid;
  v_existing_wait_pos integer;
  v_active_count integer;
  v_next_position integer;
  v_new_reg_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF NOT public.has_college_permission(target_college_id, 'event.register') THEN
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

  IF v_event.status <> 'published' THEN
    RAISE EXCEPTION 'EVENT_NOT_OPEN';
  END IF;

  IF v_event.registration_deadline IS NOT NULL AND v_event.registration_deadline <= now() THEN
    RAISE EXCEPTION 'DEADLINE_PASSED';
  END IF;

  IF v_event.ends_at <= now() THEN
    RAISE EXCEPTION 'EVENT_ENDED';
  END IF;

  SELECT id
  INTO v_existing_reg_id
  FROM public.event_registrations
  WHERE college_id = target_college_id
    AND event_id = target_event_id
    AND user_id = v_user_id
    AND status = 'registered';

  IF v_existing_reg_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'outcome', 'already_registered',
      'registrationId', v_existing_reg_id
    );
  END IF;

  SELECT position
  INTO v_existing_wait_pos
  FROM public.event_waitlist
  WHERE college_id = target_college_id
    AND event_id = target_event_id
    AND user_id = v_user_id
    AND status = 'waiting';

  IF v_existing_wait_pos IS NOT NULL THEN
    RETURN jsonb_build_object(
      'outcome', 'already_waitlisted',
      'position', v_existing_wait_pos
    );
  END IF;

  SELECT count(*)::integer
  INTO v_active_count
  FROM public.event_registrations
  WHERE college_id = target_college_id
    AND event_id = target_event_id
    AND status = 'registered';

  IF v_event.capacity IS NULL OR v_active_count < v_event.capacity THEN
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
      v_user_id,
      'registered',
      target_code_hash
    )
    RETURNING id INTO v_new_reg_id;

    RETURN jsonb_build_object(
      'outcome', 'registered',
      'registrationId', v_new_reg_id
    );
  END IF;

  SELECT COALESCE(MAX(position), 0) + 1
  INTO v_next_position
  FROM public.event_waitlist
  WHERE college_id = target_college_id
    AND event_id = target_event_id;

  INSERT INTO public.event_waitlist (
    college_id,
    event_id,
    user_id,
    position,
    status
  )
  VALUES (
    target_college_id,
    target_event_id,
    v_user_id,
    v_next_position,
    'waiting'
  );

  RETURN jsonb_build_object(
    'outcome', 'waitlisted',
    'position', v_next_position
  );
END;
$$;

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
    -- Promote next waiting attendee if capacity permits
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
    END IF;

    RETURN jsonb_build_object(
      'outcome', 'cancelled_registration',
      'promotedUserId', v_next_wait.user_id,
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

CREATE OR REPLACE FUNCTION public.check_in_event_qr(
  target_college_id uuid,
  target_event_id uuid,
  target_code_hash text,
  check_in_method text DEFAULT 'qr'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_scanner_id uuid := auth.uid();
  v_event public.events%ROWTYPE;
  v_reg public.event_registrations%ROWTYPE;
  v_attendance_id uuid;
BEGIN
  IF v_scanner_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  SELECT *
  INTO v_event
  FROM public.events
  WHERE college_id = target_college_id
    AND id = target_event_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;

  IF NOT (
    public.has_college_permission(target_college_id, 'event.checkin')
    OR (
      v_event.club_id IS NOT NULL
      AND public.has_college_permission(target_college_id, 'event.checkin', 'club', v_event.club_id)
    )
    OR v_event.created_by = v_scanner_id
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT *
  INTO v_reg
  FROM public.event_registrations
  WHERE college_id = target_college_id
    AND event_id = target_event_id
    AND registration_code_hash = target_code_hash
    AND status = 'registered'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_TICKET';
  END IF;

  INSERT INTO public.event_attendance (
    college_id,
    event_id,
    registration_id,
    checked_in_by,
    method
  )
  VALUES (
    target_college_id,
    target_event_id,
    v_reg.id,
    v_scanner_id,
    check_in_method
  )
  RETURNING id INTO v_attendance_id;

  RETURN jsonb_build_object(
    'attendanceId', v_attendance_id,
    'registrationId', v_reg.id,
    'attendeeUserId', v_reg.user_id
  );
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'ALREADY_CHECKED_IN';
END;
$$;

REVOKE ALL ON FUNCTION public.register_for_event(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_event_registration(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.check_in_event_qr(uuid, uuid, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.register_for_event(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_event_registration(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_in_event_qr(uuid, uuid, text, text) TO authenticated;

-- ============================================================================
-- 3. Row Level Security Policies
-- ============================================================================
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_feedback ENABLE ROW LEVEL SECURITY;

-- events:
CREATE POLICY "events_select_scoped"
  ON public.events FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      status IN ('published', 'completed')
      OR created_by = auth.uid()
      OR public.has_college_permission(college_id, 'event.approve')
      OR (club_id IS NOT NULL AND public.has_college_permission(college_id, 'event.create', 'club', club_id))
    )
  );

CREATE POLICY "events_insert_creator"
  ON public.events FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND status = 'draft'
    AND approval_state = 'not_submitted'
    AND published_at IS NULL
    AND public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'event.create')
      OR (
        club_id IS NOT NULL
        AND public.has_college_permission(college_id, 'event.create', 'club', club_id)
      )
    )
    AND (
      club_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.clubs cl
        WHERE cl.college_id = events.college_id
          AND cl.id = events.club_id
          AND cl.status = 'approved'
      )
    )
  );

CREATE POLICY "events_update_authorized"
  ON public.events FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'event.approve')
      OR public.has_college_permission(college_id, 'event.publish')
      OR (club_id IS NOT NULL AND public.has_college_permission(college_id, 'event.publish', 'club', club_id))
      OR created_by = auth.uid()
    )
  )
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'event.approve')
      OR public.has_college_permission(college_id, 'event.publish')
      OR (club_id IS NOT NULL AND public.has_college_permission(college_id, 'event.publish', 'club', club_id))
      OR (
        created_by = auth.uid()
        AND status IN ('draft', 'submitted', 'changes_requested', 'cancelled', 'completed')
      )
    )
  );

-- event_approvals:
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
          AND e.created_by = auth.uid()
      )
    )
  );

CREATE POLICY "event_approvals_insert_reviewer"
  ON public.event_approvals FOR INSERT TO authenticated
  WITH CHECK (
    reviewer_id = auth.uid()
    AND public.has_college_permission(college_id, 'event.approve')
  );

-- event_registrations:
CREATE POLICY "event_registrations_select_self_or_organizer"
  ON public.event_registrations FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      user_id = auth.uid()
      OR public.has_college_permission(college_id, 'event.checkin')
      OR EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.college_id = event_registrations.college_id
          AND e.id = event_registrations.event_id
          AND (
            e.created_by = auth.uid()
            OR (e.club_id IS NOT NULL AND public.has_college_permission(college_id, 'event.checkin', 'club', e.club_id))
          )
      )
    )
  );

-- event_waitlist:
CREATE POLICY "event_waitlist_select_self_or_organizer"
  ON public.event_waitlist FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      user_id = auth.uid()
      OR public.has_college_permission(college_id, 'event.checkin')
      OR EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.college_id = event_waitlist.college_id
          AND e.id = event_waitlist.event_id
          AND e.created_by = auth.uid()
      )
    )
  );

-- event_attendance:
CREATE POLICY "event_attendance_select_self_or_organizer"
  ON public.event_attendance FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      public.has_college_permission(college_id, 'event.checkin')
      OR EXISTS (
        SELECT 1 FROM public.event_registrations er
        WHERE er.college_id = event_attendance.college_id
          AND er.id = event_attendance.registration_id
          AND er.user_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.college_id = event_attendance.college_id
          AND e.id = event_attendance.event_id
          AND (
            e.created_by = auth.uid()
            OR (e.club_id IS NOT NULL AND public.has_college_permission(college_id, 'event.checkin', 'club', e.club_id))
          )
      )
    )
  );

-- event_feedback:
CREATE POLICY "event_feedback_select_member"
  ON public.event_feedback FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (status = 'visible' OR user_id = auth.uid() OR public.has_college_permission(college_id, 'social.moderate'))
  );

CREATE POLICY "event_feedback_insert_attendee"
  ON public.event_feedback FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_active_college_member(college_id)
    AND EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.college_id = event_feedback.college_id
        AND e.id = event_feedback.event_id
        AND e.status = 'completed'
    )
  );
