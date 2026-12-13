-- Phase 5: Student Profiles/Privacy, Campus Feed, Interactions, Follows, Blocks, and Moderation
-- Forward-only migration building on Phases 1–4 tenant, club, and RBAC isolation.

-- ============================================================================
-- 1. Profile Privacy Controls
-- ============================================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS profile_visibility text NOT NULL DEFAULT 'campus'
    CHECK (profile_visibility IN ('campus', 'followers_only', 'private')),
  ADD COLUMN IF NOT EXISTS require_follow_approval boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS show_academic_info boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_clubs_and_events boolean NOT NULL DEFAULT true;

-- ============================================================================
-- 2. Social Tables
-- ============================================================================
CREATE TABLE public.posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  club_id uuid,
  post_type text NOT NULL DEFAULT 'update'
    CHECK (post_type IN ('update', 'photo', 'club_update', 'question')),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 3000),
  visibility text NOT NULL DEFAULT 'campus'
    CHECK (visibility IN ('campus', 'followers_only', 'club_only')),
  status text NOT NULL DEFAULT 'published'
    CHECK (status IN ('published', 'hidden', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, id),
  CHECK (visibility <> 'club_only' OR club_id IS NOT NULL),
  CONSTRAINT posts_author_same_tenant_fk
    FOREIGN KEY (college_id, author_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT posts_club_same_tenant_fk
    FOREIGN KEY (college_id, club_id)
    REFERENCES public.clubs (college_id, id)
    ON DELETE RESTRICT
);

CREATE TRIGGER posts_set_updated_at
  BEFORE UPDATE ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX posts_college_feed_idx
  ON public.posts (college_id, created_at DESC, id DESC);
CREATE INDEX posts_college_status_idx
  ON public.posts (college_id, status);

CREATE TABLE public.post_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  post_id uuid NOT NULL,
  object_path text NOT NULL,
  media_type text NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT post_media_post_same_tenant_fk
    FOREIGN KEY (college_id, post_id)
    REFERENCES public.posts (college_id, id)
    ON DELETE CASCADE
);

CREATE TABLE public.comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  post_id uuid NOT NULL,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  parent_comment_id uuid,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1500),
  status text NOT NULL DEFAULT 'visible'
    CHECK (status IN ('visible', 'hidden', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, id),
  CONSTRAINT comments_post_same_tenant_fk
    FOREIGN KEY (college_id, post_id)
    REFERENCES public.posts (college_id, id)
    ON DELETE CASCADE,
  CONSTRAINT comments_parent_same_tenant_fk
    FOREIGN KEY (college_id, parent_comment_id)
    REFERENCES public.comments (college_id, id)
    ON DELETE CASCADE,
  CONSTRAINT comments_author_same_tenant_fk
    FOREIGN KEY (college_id, author_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX comments_post_idx
  ON public.comments (college_id, post_id, created_at ASC);

CREATE TABLE public.post_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  post_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reaction_type text NOT NULL DEFAULT 'like' CHECK (reaction_type IN ('like', 'celebrate', 'helpful')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, post_id, user_id),
  CONSTRAINT post_reactions_post_same_tenant_fk
    FOREIGN KEY (college_id, post_id)
    REFERENCES public.posts (college_id, id)
    ON DELETE CASCADE,
  CONSTRAINT post_reactions_user_same_tenant_fk
    FOREIGN KEY (college_id, user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE TABLE public.saved_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  post_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (college_id, post_id, user_id),
  CONSTRAINT saved_posts_post_same_tenant_fk
    FOREIGN KEY (college_id, post_id)
    REFERENCES public.posts (college_id, id)
    ON DELETE CASCADE,
  CONSTRAINT saved_posts_user_same_tenant_fk
    FOREIGN KEY (college_id, user_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE TABLE public.follows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  follower_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  followed_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'accepted' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (follower_id <> followed_id),
  UNIQUE (college_id, follower_id, followed_id),
  CONSTRAINT follows_follower_same_tenant_fk
    FOREIGN KEY (college_id, follower_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT follows_followed_same_tenant_fk
    FOREIGN KEY (college_id, followed_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE TRIGGER follows_set_updated_at
  BEFORE UPDATE ON public.follows
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX follows_follower_idx ON public.follows (college_id, follower_id);
CREATE INDEX follows_followed_idx ON public.follows (college_id, followed_id);

CREATE TABLE public.blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  blocker_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (blocker_id <> blocked_id),
  UNIQUE (college_id, blocker_id, blocked_id),
  CONSTRAINT blocks_blocker_same_tenant_fk
    FOREIGN KEY (college_id, blocker_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE,
  CONSTRAINT blocks_blocked_same_tenant_fk
    FOREIGN KEY (college_id, blocked_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

-- ============================================================================
-- 3. Moderation Tables
-- ============================================================================
CREATE TABLE public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('post', 'comment', 'user')),
  target_id uuid NOT NULL,
  reason text NOT NULL CHECK (reason IN ('spam', 'harassment', 'misinformation', 'inappropriate', 'other')),
  details text NOT NULL DEFAULT '' CHECK (char_length(details) <= 1000),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'reviewing', 'resolved_action_taken', 'dismissed')),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reports_reporter_same_tenant_fk
    FOREIGN KEY (college_id, reporter_id)
    REFERENCES public.college_memberships (college_id, user_id)
    ON DELETE CASCADE
);

CREATE INDEX reports_college_status_idx ON public.reports (college_id, status, created_at DESC);

CREATE TABLE public.moderation_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  moderator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  target_type text NOT NULL CHECK (target_type IN ('post', 'comment', 'user')),
  target_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('hide_post', 'restore_post', 'hide_comment', 'suspend_member', 'dismiss_report')),
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 4. Social Helper Functions & Row Level Security
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_blocked_between(
  target_college_id uuid,
  user_a uuid,
  user_b uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.blocks b
    WHERE b.college_id = target_college_id
      AND (
        (b.blocker_id = user_a AND b.blocked_id = user_b)
        OR (b.blocker_id = user_b AND b.blocked_id = user_a)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_social_post(
  target_college_id uuid,
  target_post_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.posts p
    WHERE p.college_id = target_college_id
      AND p.id = target_post_id
      AND public.is_active_college_member(target_college_id)
      AND (
        public.has_college_permission(target_college_id, 'social.moderate')
        OR (
          p.status = 'published'
          AND NOT public.is_blocked_between(target_college_id, auth.uid(), p.author_id)
          AND (
            p.author_id = auth.uid()
            OR p.visibility = 'campus'
            OR (
              p.visibility = 'followers_only'
              AND EXISTS (
                SELECT 1 FROM public.follows f
                WHERE f.college_id = target_college_id
                  AND f.follower_id = auth.uid()
                  AND f.followed_id = p.author_id
                  AND f.status = 'accepted'
              )
            )
            OR (
              p.visibility = 'club_only'
              AND p.club_id IS NOT NULL
              AND public.is_active_club_member(target_college_id, p.club_id)
            )
          )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_blocked_between(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_social_post(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_blocked_between(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_social_post(uuid, uuid) TO authenticated;

ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_actions ENABLE ROW LEVEL SECURITY;

-- posts:
CREATE POLICY "posts_select_visible_same_tenant"
  ON public.posts FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      author_id = auth.uid()
      OR public.can_view_social_post(college_id, id)
    )
  );

CREATE POLICY "posts_insert_member"
  ON public.posts FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND status = 'published'
    AND public.has_college_permission(college_id, 'social.post.create')
    AND (
      club_id IS NULL
      OR public.is_active_club_member(college_id, club_id)
    )
  );

CREATE POLICY "posts_update_author_or_moderator"
  ON public.posts FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      author_id = auth.uid()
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

-- post_media:
CREATE POLICY "post_media_select_via_post"
  ON public.post_media FOR SELECT TO authenticated
  USING (public.can_view_social_post(college_id, post_id));

CREATE POLICY "post_media_insert_author"
  ON public.post_media FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_college_member(college_id)
    AND EXISTS (
      SELECT 1 FROM public.posts p
      WHERE p.college_id = post_media.college_id
        AND p.id = post_media.post_id
        AND p.author_id = auth.uid()
    )
  );

-- comments:
CREATE POLICY "comments_select_via_post"
  ON public.comments FOR SELECT TO authenticated
  USING (
    public.can_view_social_post(college_id, post_id)
    AND (
      status = 'visible'
      OR author_id = auth.uid()
      OR public.has_college_permission(college_id, 'social.moderate')
    )
  );

CREATE POLICY "comments_insert_member"
  ON public.comments FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND status = 'visible'
    AND public.has_college_permission(college_id, 'social.comment.create')
    AND public.can_view_social_post(college_id, post_id)
  );

CREATE POLICY "comments_update_author_or_moderator"
  ON public.comments FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (author_id = auth.uid() OR public.has_college_permission(college_id, 'social.moderate'))
  );

-- post_reactions & saved_posts:
CREATE POLICY "post_reactions_select_via_post"
  ON public.post_reactions FOR SELECT TO authenticated
  USING (public.can_view_social_post(college_id, post_id));

CREATE POLICY "post_reactions_manage_own"
  ON public.post_reactions FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.is_active_college_member(college_id))
  WITH CHECK (user_id = auth.uid() AND public.can_view_social_post(college_id, post_id));

CREATE POLICY "saved_posts_manage_own"
  ON public.saved_posts FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.is_active_college_member(college_id))
  WITH CHECK (user_id = auth.uid() AND public.can_view_social_post(college_id, post_id));

-- follows:
CREATE POLICY "follows_select_same_college"
  ON public.follows FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      follower_id = auth.uid()
      OR followed_id = auth.uid()
      OR status = 'accepted'
    )
  );

CREATE POLICY "follows_insert_own"
  ON public.follows FOR INSERT TO authenticated
  WITH CHECK (
    follower_id = auth.uid()
    AND public.is_active_college_member(college_id)
    AND NOT public.is_blocked_between(college_id, auth.uid(), followed_id)
  );

CREATE POLICY "follows_update_or_delete_participant"
  ON public.follows FOR UPDATE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (follower_id = auth.uid() OR followed_id = auth.uid())
  );

CREATE POLICY "follows_delete_participant"
  ON public.follows FOR DELETE TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (follower_id = auth.uid() OR followed_id = auth.uid())
  );

-- blocks:
CREATE POLICY "blocks_manage_own"
  ON public.blocks FOR ALL TO authenticated
  USING (blocker_id = auth.uid() AND public.is_active_college_member(college_id))
  WITH CHECK (blocker_id = auth.uid() AND public.is_active_college_member(college_id));

-- reports & moderation_actions:
CREATE POLICY "reports_select_own_or_moderator"
  ON public.reports FOR SELECT TO authenticated
  USING (
    public.is_active_college_member(college_id)
    AND (
      reporter_id = auth.uid()
      OR public.has_college_permission(college_id, 'social.moderate')
    )
  );

CREATE POLICY "reports_insert_member"
  ON public.reports FOR INSERT TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND status = 'open'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND public.is_active_college_member(college_id)
  );

CREATE POLICY "reports_update_moderator"
  ON public.reports FOR UPDATE TO authenticated
  USING (public.has_college_permission(college_id, 'social.moderate'))
  WITH CHECK (public.has_college_permission(college_id, 'social.moderate'));

CREATE POLICY "moderation_actions_select_moderator"
  ON public.moderation_actions FOR SELECT TO authenticated
  USING (public.has_college_permission(college_id, 'social.moderate'));

CREATE POLICY "moderation_actions_insert_moderator"
  ON public.moderation_actions FOR INSERT TO authenticated
  WITH CHECK (
    moderator_id = auth.uid()
    AND public.has_college_permission(college_id, 'social.moderate')
  );
