import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/http/errors";
import { encodeCursor, type CursorPayload } from "@/lib/http/pagination";
import {
  extractCollegeIdFromStoragePath,
  parseTenantStoragePath,
  PRIVATE_BUCKET_NAME,
  SIGNED_URL_EXPIRES_SECONDS,
} from "@/lib/storage/validation";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { recordAuditLog, type TenantContext } from "@/modules/authorization/service";

export interface PostRecord {
  id: string;
  collegeId: string;
  authorId: string;
  authorName: string;
  clubId: string | null;
  postType: string;
  body: string;
  visibility: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  reactionCount: number;
  commentCount: number;
  viewerReacted: boolean;
  viewerSaved: boolean;
  media: Array<{
    id: string;
    objectPath: string;
    mediaType: string;
    signedUrl: string | null;
  }>;
}

export interface CommentRecord {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  parentCommentId: string | null;
  body: string;
  status: string;
  createdAt: string;
}

export interface CampusPersonRecord {
  userId: string;
  displayName: string;
  membershipType: string;
  bio: string;
  followStatus: "none" | "pending" | "accepted";
  incomingPendingFollow: boolean;
  isBlocked: boolean;
}

export interface CampusProfileView {
  userId: string;
  displayName: string;
  bio: string;
  skills: string[];
  interests: string[];
  portfolioUrl: string | null;
  linkedinUrl: string | null;
  githubUrl: string | null;
  profileVisibility: "campus" | "followers_only" | "private";
  requireFollowApproval: boolean;
  showAcademicInfo: boolean;
  showClubsAndEvents: boolean;
  academicInfo: { program: string | null; academicYear: string | null } | null;
  clubs: Array<{ id: string; name: string }>;
  followStatus: "self" | "none" | "pending" | "accepted";
}

export interface ModerationReportRecord {
  id: string;
  reporterId: string;
  targetType: string;
  targetId: string;
  reason: string;
  details: string;
  status: string;
  createdAt: string;
}

function unwrapProfileName(raw: unknown): string {
  const row = Array.isArray(raw) ? raw[0] : raw;
  return (row as { display_name?: string } | null)?.display_name || "Campus Member";
}

async function isBlockedBetween(
  supabase: SupabaseClient,
  collegeId: string,
  userA: string,
  userB: string
): Promise<boolean> {
  if (userA === userB) return false;
  const { data } = await supabase
    .from("blocks")
    .select("id")
    .eq("college_id", collegeId)
    .or(
      `and(blocker_id.eq.${userA},blocked_id.eq.${userB}),and(blocker_id.eq.${userB},blocked_id.eq.${userA})`
    )
    .limit(1);

  return (data ?? []).length > 0;
}

export async function updateSocialPrivacy(params: {
  supabase: SupabaseClient;
  userId: string;
  input: {
    profileVisibility?: "campus" | "followers_only" | "private";
    requireFollowApproval?: boolean;
    showAcademicInfo?: boolean;
    showClubsAndEvents?: boolean;
  };
}): Promise<{
  profileVisibility: string;
  requireFollowApproval: boolean;
  showAcademicInfo: boolean;
  showClubsAndEvents: boolean;
}> {
  const updates: Record<string, unknown> = {};
  if (params.input.profileVisibility !== undefined)
    updates.profile_visibility = params.input.profileVisibility;
  if (params.input.requireFollowApproval !== undefined)
    updates.require_follow_approval = params.input.requireFollowApproval;
  if (params.input.showAcademicInfo !== undefined)
    updates.show_academic_info = params.input.showAcademicInfo;
  if (params.input.showClubsAndEvents !== undefined)
    updates.show_clubs_and_events = params.input.showClubsAndEvents;

  const query =
    Object.keys(updates).length > 0
      ? params.supabase
          .from("profiles")
          .update(updates)
          .eq("id", params.userId)
          .select(
            "profile_visibility, require_follow_approval, show_academic_info, show_clubs_and_events"
          )
          .single()
      : params.supabase
          .from("profiles")
          .select(
            "profile_visibility, require_follow_approval, show_academic_info, show_clubs_and_events"
          )
          .eq("id", params.userId)
          .single();

  const { data, error } = await query;
  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to update privacy settings.",
      status: 500,
    });
  }

  return {
    profileVisibility: data.profile_visibility as string,
    requireFollowApproval: Boolean(data.require_follow_approval),
    showAcademicInfo: Boolean(data.show_academic_info),
    showClubsAndEvents: Boolean(data.show_clubs_and_events),
  };
}

export async function getCampusUserProfile(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  targetUserId: string;
}): Promise<CampusProfileView> {
  const isSelf = params.targetUserId === params.tenant.userId;

  if (
    !isSelf &&
    (await isBlockedBetween(
      params.supabase,
      params.tenant.collegeId,
      params.tenant.userId,
      params.targetUserId
    ))
  ) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "You cannot view this profile due to block settings.",
      status: 403,
    });
  }

  const [{ data: membership }, { data: profile }] = await Promise.all([
    params.supabase
      .from("college_memberships")
      .select("user_id, program, academic_year, status")
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", params.targetUserId)
      .eq("status", "active")
      .maybeSingle(),
    params.supabase
      .from("profiles")
      .select(
        "id, display_name, bio, skills, interests, portfolio_url, linkedin_url, github_url, profile_visibility, require_follow_approval, show_academic_info, show_clubs_and_events"
      )
      .eq("id", params.targetUserId)
      .maybeSingle(),
  ]);

  if (!membership || !profile) {
    throw new ApiError({ code: "NOT_FOUND", message: "Campus profile not found.", status: 404 });
  }

  let followStatus: "self" | "none" | "pending" | "accepted" = isSelf ? "self" : "none";
  if (!isSelf) {
    const { data: followRow } = await params.supabase
      .from("follows")
      .select("status")
      .eq("college_id", params.tenant.collegeId)
      .eq("follower_id", params.tenant.userId)
      .eq("followed_id", params.targetUserId)
      .maybeSingle();
    if (followRow?.status === "pending" || followRow?.status === "accepted") {
      followStatus = followRow.status;
    }
  }

  const visibility = profile.profile_visibility as "campus" | "followers_only" | "private";
  if (!isSelf) {
    if (visibility === "private") {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "This student profile is private.",
        status: 403,
      });
    }
    if (visibility === "followers_only" && followStatus !== "accepted") {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "This profile is visible to accepted campus followers only.",
        status: 403,
      });
    }
  }

  const showAcademicInfo = Boolean(profile.show_academic_info);
  const showClubsAndEvents = Boolean(profile.show_clubs_and_events);

  let clubs: Array<{ id: string; name: string }> = [];
  if (isSelf || showClubsAndEvents) {
    const { data: clubRows } = await params.supabase
      .from("club_memberships")
      .select("club_id, clubs(id, name, status)")
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", params.targetUserId)
      .eq("status", "active");

    clubs = (clubRows ?? [])
      .map((r) => {
        const c = Array.isArray(r.clubs) ? r.clubs[0] : r.clubs;
        const club = c as { id: string; name: string; status: string } | null;
        return club && club.status === "approved" ? { id: club.id, name: club.name } : null;
      })
      .filter((x): x is { id: string; name: string } => x !== null);
  }

  return {
    userId: params.targetUserId,
    displayName: (profile.display_name as string) || "Campus Member",
    bio: (profile.bio as string) || "",
    skills: (profile.skills as string[]) ?? [],
    interests: (profile.interests as string[]) ?? [],
    portfolioUrl: (profile.portfolio_url as string | null) ?? null,
    linkedinUrl: (profile.linkedin_url as string | null) ?? null,
    githubUrl: (profile.github_url as string | null) ?? null,
    profileVisibility: visibility,
    requireFollowApproval: Boolean(profile.require_follow_approval),
    showAcademicInfo,
    showClubsAndEvents,
    academicInfo:
      isSelf || showAcademicInfo
        ? {
            program: (membership.program as string | null) ?? null,
            academicYear: (membership.academic_year as string | null) ?? null,
          }
        : null,
    clubs,
    followStatus,
  };
}

export async function listCampusPeople(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  queryText?: string;
}): Promise<CampusPersonRecord[]> {
  const [
    { data: memberRows, error },
    { data: outgoingFollows },
    { data: incomingFollows },
    { data: blockRows },
  ] = await Promise.all([
    params.supabase
      .from("college_memberships")
      .select("user_id, membership_type, profiles:user_id(display_name, bio, profile_visibility)")
      .eq("college_id", params.tenant.collegeId)
      .eq("status", "active")
      .neq("user_id", params.tenant.userId)
      .limit(60),
    params.supabase
      .from("follows")
      .select("followed_id, status")
      .eq("college_id", params.tenant.collegeId)
      .eq("follower_id", params.tenant.userId),
    params.supabase
      .from("follows")
      .select("follower_id, status")
      .eq("college_id", params.tenant.collegeId)
      .eq("followed_id", params.tenant.userId)
      .eq("status", "pending"),
    params.supabase
      .from("blocks")
      .select("blocker_id, blocked_id")
      .eq("college_id", params.tenant.collegeId)
      .or(`blocker_id.eq.${params.tenant.userId},blocked_id.eq.${params.tenant.userId}`),
  ]);

  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load campus directory.",
      status: 500,
    });
  }

  const followMap = new Map<string, "pending" | "accepted">();
  for (const f of outgoingFollows ?? []) {
    if (f.status === "pending" || f.status === "accepted") {
      followMap.set(f.followed_id as string, f.status);
    }
  }
  const incomingSet = new Set<string>((incomingFollows ?? []).map((f) => f.follower_id as string));
  const blockedByMe = new Set<string>();
  const blockedMe = new Set<string>();
  for (const b of blockRows ?? []) {
    if (b.blocker_id === params.tenant.userId) blockedByMe.add(b.blocked_id as string);
    if (b.blocked_id === params.tenant.userId) blockedMe.add(b.blocker_id as string);
  }

  const search = params.queryText?.trim().toLowerCase() ?? "";
  const results: CampusPersonRecord[] = [];

  for (const row of (memberRows ?? []) as Array<Record<string, unknown>>) {
    const uid = row.user_id as string;
    if (blockedMe.has(uid)) continue;
    const rawProf = row.profiles as
      | { display_name?: string; bio?: string; profile_visibility?: string }
      | Array<{ display_name?: string; bio?: string; profile_visibility?: string }>
      | null;
    const prof = Array.isArray(rawProf) ? rawProf[0] : rawProf;
    if (!prof || prof.profile_visibility === "private") continue;

    const displayName = prof.display_name || "Campus Member";
    if (search && !displayName.toLowerCase().includes(search)) continue;

    results.push({
      userId: uid,
      displayName,
      membershipType: row.membership_type as string,
      bio: prof.bio || "",
      followStatus: followMap.get(uid) ?? "none",
      incomingPendingFollow: incomingSet.has(uid),
      isBlocked: blockedByMe.has(uid),
    });
  }

  return results;
}

export async function listFeed(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  savedOnly?: boolean;
  limit: number;
  cursor: CursorPayload | null;
}): Promise<{ items: PostRecord[]; nextCursor: string | null }> {
  let savedPostIds: Set<string> | null = null;
  if (params.savedOnly) {
    const { data: savedRows } = await params.supabase
      .from("saved_posts")
      .select("post_id")
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", params.tenant.userId);
    savedPostIds = new Set((savedRows ?? []).map((r) => r.post_id as string));
    if (savedPostIds.size === 0) {
      return { items: [], nextCursor: null };
    }
  }

  let query = params.supabase
    .from("posts")
    .select(
      "id, college_id, author_id, club_id, post_type, body, visibility, status, created_at, updated_at, profiles:author_id(display_name), post_media(id, object_path, media_type, sort_order)"
    )
    .eq("college_id", params.tenant.collegeId)
    .eq("status", "published")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(params.limit + 1);

  if (savedPostIds) {
    query = query.in("id", Array.from(savedPostIds));
  }

  if (params.cursor) {
    query = query.or(
      `created_at.lt.${params.cursor.createdAt},and(created_at.eq.${params.cursor.createdAt},id.lt.${params.cursor.id})`
    );
  }

  const { data, error } = await query;
  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load campus feed.",
      status: 500,
    });
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const hasMore = rows.length > params.limit;
  const pageRows = hasMore ? rows.slice(0, params.limit) : rows;
  const postIds = pageRows.map((r) => r.id as string);

  const [reactionsRes, commentsRes, savesRes] =
    postIds.length > 0
      ? await Promise.all([
          params.supabase
            .from("post_reactions")
            .select("post_id, user_id")
            .eq("college_id", params.tenant.collegeId)
            .in("post_id", postIds),
          params.supabase
            .from("comments")
            .select("post_id")
            .eq("college_id", params.tenant.collegeId)
            .eq("status", "visible")
            .in("post_id", postIds),
          params.supabase
            .from("saved_posts")
            .select("post_id")
            .eq("college_id", params.tenant.collegeId)
            .eq("user_id", params.tenant.userId)
            .in("post_id", postIds),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }];

  const reactionCounts = new Map<string, number>();
  const viewerReactedSet = new Set<string>();
  for (const r of reactionsRes.data ?? []) {
    const pid = r.post_id as string;
    reactionCounts.set(pid, (reactionCounts.get(pid) ?? 0) + 1);
    if (r.user_id === params.tenant.userId) viewerReactedSet.add(pid);
  }

  const commentCounts = new Map<string, number>();
  for (const c of commentsRes.data ?? []) {
    const pid = c.post_id as string;
    commentCounts.set(pid, (commentCounts.get(pid) ?? 0) + 1);
  }

  const viewerSavedSet = new Set<string>((savesRes.data ?? []).map((s) => s.post_id as string));

  const items: PostRecord[] = await Promise.all(
    pageRows.map(async (row) => {
      const pid = row.id as string;
      const rawMedia = (row.post_media as Array<Record<string, unknown>> | null) ?? [];
      const media = await Promise.all(
        rawMedia.map(async (m) => {
          const objPath = m.object_path as string;
          const pathCollege = extractCollegeIdFromStoragePath(objPath);
          let signedUrl: string | null = null;
          if (pathCollege === params.tenant.collegeId) {
            const { data: signed } = await params.supabase.storage
              .from(PRIVATE_BUCKET_NAME)
              .createSignedUrl(objPath, SIGNED_URL_EXPIRES_SECONDS);
            signedUrl = signed?.signedUrl ?? null;
          }
          return {
            id: m.id as string,
            objectPath: objPath,
            mediaType: m.media_type as string,
            signedUrl,
          };
        })
      );

      return {
        id: pid,
        collegeId: row.college_id as string,
        authorId: row.author_id as string,
        authorName: unwrapProfileName(row.profiles),
        clubId: (row.club_id as string | null) ?? null,
        postType: row.post_type as string,
        body: row.body as string,
        visibility: row.visibility as string,
        status: row.status as string,
        createdAt: row.created_at as string,
        updatedAt: row.updated_at as string,
        reactionCount: reactionCounts.get(pid) ?? 0,
        commentCount: commentCounts.get(pid) ?? 0,
        viewerReacted: viewerReactedSet.has(pid),
        viewerSaved: viewerSavedSet.has(pid),
        media,
      };
    })
  );

  const last = items[items.length - 1];
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
}

export async function createPost(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  input: {
    postType: "update" | "photo" | "club_update" | "question";
    body: string;
    visibility: "campus" | "followers_only" | "club_only";
    clubId?: string | null;
    media: Array<{ objectPath: string; mediaType: string; sizeBytes: number }>;
  };
}): Promise<{ id: string }> {
  for (const item of params.input.media) {
    const parsedPath = parseTenantStoragePath(item.objectPath);
    if (
      !parsedPath ||
      parsedPath.collegeId !== params.tenant.collegeId ||
      parsedPath.category !== "attachments" ||
      parsedPath.ownerUserId !== params.tenant.userId
    ) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "Media attachments must be your own uploaded attachments in this college.",
        status: 403,
      });
    }
  }

  if (params.input.clubId) {
    const { data: clubMem } = await params.supabase
      .from("club_memberships")
      .select("id")
      .eq("college_id", params.tenant.collegeId)
      .eq("club_id", params.input.clubId)
      .eq("user_id", params.tenant.userId)
      .eq("status", "active")
      .maybeSingle();

    if (!clubMem) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "You must be an active member of the club to post on its behalf.",
        status: 403,
      });
    }
  }

  const { data: created, error } = await params.supabase
    .from("posts")
    .insert({
      college_id: params.tenant.collegeId,
      author_id: params.tenant.userId,
      club_id: params.input.clubId ?? null,
      post_type: params.input.postType,
      body: params.input.body,
      visibility: params.input.visibility,
      status: "published",
    })
    .select("id")
    .single();

  if (error || !created) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to publish post.",
      status: 500,
    });
  }

  if (params.input.media.length > 0) {
    const { error: mediaErr } = await params.supabase.from("post_media").insert(
      params.input.media.map((m, idx) => ({
        college_id: params.tenant.collegeId,
        post_id: created.id,
        object_path: m.objectPath,
        media_type: m.mediaType,
        size_bytes: m.sizeBytes,
        sort_order: idx,
      }))
    );

    if (mediaErr) {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Unable to attach post media.",
        status: 500,
      });
    }
  }

  return { id: created.id as string };
}

export async function reactToPost(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  postId: string;
  reactionType: "like" | "celebrate" | "helpful";
}): Promise<void> {
  const { data: post } = await params.supabase
    .from("posts")
    .select("id, author_id")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.postId)
    .eq("status", "published")
    .maybeSingle();

  if (!post) {
    throw new ApiError({ code: "NOT_FOUND", message: "Post not found.", status: 404 });
  }

  if (
    await isBlockedBetween(
      params.supabase,
      params.tenant.collegeId,
      params.tenant.userId,
      post.author_id as string
    )
  ) {
    throw new ApiError({ code: "FORBIDDEN", message: "Interaction blocked.", status: 403 });
  }

  const { error } = await params.supabase.from("post_reactions").upsert(
    {
      college_id: params.tenant.collegeId,
      post_id: params.postId,
      user_id: params.tenant.userId,
      reaction_type: params.reactionType,
    },
    { onConflict: "college_id,post_id,user_id" }
  );

  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to save reaction.",
      status: 500,
    });
  }
}

export async function removeReaction(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  postId: string;
}): Promise<void> {
  const { error } = await params.supabase
    .from("post_reactions")
    .delete()
    .eq("college_id", params.tenant.collegeId)
    .eq("post_id", params.postId)
    .eq("user_id", params.tenant.userId);

  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to remove reaction.",
      status: 500,
    });
  }
}

export async function listComments(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  postId: string;
}): Promise<CommentRecord[]> {
  const { data: post } = await params.supabase
    .from("posts")
    .select("id")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.postId)
    .maybeSingle();

  if (!post) {
    throw new ApiError({ code: "NOT_FOUND", message: "Post not found.", status: 404 });
  }

  const { data, error } = await params.supabase
    .from("comments")
    .select(
      "id, post_id, author_id, parent_comment_id, body, status, created_at, profiles:author_id(display_name)"
    )
    .eq("college_id", params.tenant.collegeId)
    .eq("post_id", params.postId)
    .eq("status", "visible")
    .order("created_at", { ascending: true });

  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load comments.",
      status: 500,
    });
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: row.id as string,
    postId: row.post_id as string,
    authorId: row.author_id as string,
    authorName: unwrapProfileName(row.profiles),
    parentCommentId: (row.parent_comment_id as string | null) ?? null,
    body: row.body as string,
    status: row.status as string,
    createdAt: row.created_at as string,
  }));
}

export async function createComment(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  postId: string;
  body: string;
  parentCommentId?: string | null;
}): Promise<CommentRecord> {
  const { data: post } = await params.supabase
    .from("posts")
    .select("id, author_id, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.postId)
    .eq("status", "published")
    .maybeSingle();

  if (!post) {
    throw new ApiError({ code: "NOT_FOUND", message: "Post not found.", status: 404 });
  }

  if (
    await isBlockedBetween(
      params.supabase,
      params.tenant.collegeId,
      params.tenant.userId,
      post.author_id as string
    )
  ) {
    throw new ApiError({ code: "FORBIDDEN", message: "Interaction blocked.", status: 403 });
  }

  if (params.parentCommentId) {
    const { data: parent } = await params.supabase
      .from("comments")
      .select("id")
      .eq("college_id", params.tenant.collegeId)
      .eq("post_id", params.postId)
      .eq("id", params.parentCommentId)
      .maybeSingle();

    if (!parent) {
      throw new ApiError({
        code: "VALIDATION_ERROR",
        message: "Parent comment not found on this post.",
        status: 422,
      });
    }
  }

  const { data, error } = await params.supabase
    .from("comments")
    .insert({
      college_id: params.tenant.collegeId,
      post_id: params.postId,
      author_id: params.tenant.userId,
      parent_comment_id: params.parentCommentId ?? null,
      body: params.body,
      status: "visible",
    })
    .select("id, post_id, author_id, parent_comment_id, body, status, created_at")
    .single();

  if (error || !data) {
    throw new ApiError({ code: "INTERNAL_ERROR", message: "Unable to post comment.", status: 500 });
  }

  return {
    id: data.id as string,
    postId: data.post_id as string,
    authorId: data.author_id as string,
    authorName: "You",
    parentCommentId: (data.parent_comment_id as string | null) ?? null,
    body: data.body as string,
    status: data.status as string,
    createdAt: data.created_at as string,
  };
}

export async function followUser(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  targetUserId: string;
}): Promise<{ status: "pending" | "accepted" }> {
  if (params.targetUserId === params.tenant.userId) {
    throw new ApiError({
      code: "VALIDATION_ERROR",
      message: "You cannot follow yourself.",
      status: 422,
    });
  }

  if (
    await isBlockedBetween(
      params.supabase,
      params.tenant.collegeId,
      params.tenant.userId,
      params.targetUserId
    )
  ) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Cannot follow due to block settings.",
      status: 403,
    });
  }

  const [{ data: membership }, { data: targetProfile }] = await Promise.all([
    params.supabase
      .from("college_memberships")
      .select("id")
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", params.targetUserId)
      .eq("status", "active")
      .maybeSingle(),
    params.supabase
      .from("profiles")
      .select("require_follow_approval")
      .eq("id", params.targetUserId)
      .maybeSingle(),
  ]);

  if (!membership) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Campus member not found in your college.",
      status: 404,
    });
  }

  const nextStatus = targetProfile?.require_follow_approval ? "pending" : "accepted";
  const { error } = await params.supabase.from("follows").upsert(
    {
      college_id: params.tenant.collegeId,
      follower_id: params.tenant.userId,
      followed_id: params.targetUserId,
      status: nextStatus,
    },
    { onConflict: "college_id,follower_id,followed_id" }
  );

  if (error) {
    throw new ApiError({ code: "INTERNAL_ERROR", message: "Unable to follow user.", status: 500 });
  }

  return { status: nextStatus };
}

export async function blockUser(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  targetUserId: string;
}): Promise<void> {
  if (params.targetUserId === params.tenant.userId) {
    throw new ApiError({
      code: "VALIDATION_ERROR",
      message: "You cannot block yourself.",
      status: 422,
    });
  }

  const { data: targetMember } = await params.supabase
    .from("college_memberships")
    .select("id")
    .eq("college_id", params.tenant.collegeId)
    .eq("user_id", params.targetUserId)
    .maybeSingle();

  if (!targetMember) {
    throw new ApiError({ code: "NOT_FOUND", message: "User not found in college.", status: 404 });
  }

  const { error: blockErr } = await params.supabase.from("blocks").upsert(
    {
      college_id: params.tenant.collegeId,
      blocker_id: params.tenant.userId,
      blocked_id: params.targetUserId,
    },
    { onConflict: "college_id,blocker_id,blocked_id" }
  );

  if (blockErr) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to block user.",
      status: 500,
    });
  }

  // Remove any mutual follow relationships within the college
  await params.supabase
    .from("follows")
    .delete()
    .eq("college_id", params.tenant.collegeId)
    .or(
      `and(follower_id.eq.${params.tenant.userId},followed_id.eq.${params.targetUserId}),and(follower_id.eq.${params.targetUserId},followed_id.eq.${params.tenant.userId})`
    );
}

export async function createReport(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  targetType: "post" | "comment" | "user";
  targetId: string;
  reason: string;
  details: string;
}): Promise<{ id: string; status: string }> {
  const { data, error } = await params.supabase
    .from("reports")
    .insert({
      college_id: params.tenant.collegeId,
      reporter_id: params.tenant.userId,
      target_type: params.targetType,
      target_id: params.targetId,
      reason: params.reason,
      details: params.details,
      status: "open",
    })
    .select("id, status")
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to submit report.",
      status: 500,
    });
  }

  return { id: data.id as string, status: data.status as string };
}

export async function listModerationReports(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  status?: string | null;
  limit: number;
  cursor: CursorPayload | null;
}): Promise<{ items: ModerationReportRecord[]; nextCursor: string | null }> {
  let query = params.supabase
    .from("reports")
    .select("id, reporter_id, target_type, target_id, reason, details, status, created_at")
    .eq("college_id", params.tenant.collegeId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(params.limit + 1);

  if (params.status) {
    query = query.eq("status", params.status);
  }

  if (params.cursor) {
    query = query.or(
      `created_at.lt.${params.cursor.createdAt},and(created_at.eq.${params.cursor.createdAt},id.lt.${params.cursor.id})`
    );
  }

  const { data, error } = await query;
  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load moderation queue.",
      status: 500,
    });
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const hasMore = rows.length > params.limit;
  const pageRows = hasMore ? rows.slice(0, params.limit) : rows;
  const items: ModerationReportRecord[] = pageRows.map((row) => ({
    id: row.id as string,
    reporterId: row.reporter_id as string,
    targetType: row.target_type as string,
    targetId: row.target_id as string,
    reason: row.reason as string,
    details: (row.details as string) ?? "",
    status: row.status as string,
    createdAt: row.created_at as string,
  }));

  const last = items[items.length - 1];
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
}

export async function resolveModerationReport(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  reportId: string;
  action: "hide_post" | "restore_post" | "hide_comment" | "suspend_member" | "dismiss_report";
  reason: string;
  requestId: string;
}): Promise<{ reportId: string; status: string }> {
  const { data: report, error: fetchErr } = await params.supabase
    .from("reports")
    .select("id, target_type, target_id, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.reportId)
    .maybeSingle();

  if (fetchErr || !report) {
    throw new ApiError({ code: "NOT_FOUND", message: "Report not found.", status: 404 });
  }

  if (params.action === "hide_post" || params.action === "restore_post") {
    await params.supabase
      .from("posts")
      .update({ status: params.action === "hide_post" ? "hidden" : "published" })
      .eq("college_id", params.tenant.collegeId)
      .eq("id", report.target_id);
  } else if (params.action === "hide_comment") {
    await params.supabase
      .from("comments")
      .update({ status: "hidden" })
      .eq("college_id", params.tenant.collegeId)
      .eq("id", report.target_id);
  } else if (params.action === "suspend_member") {
    const canSuspend = hasGrantedPermission({
      membershipStatus: params.tenant.membershipStatus,
      collegeStatus: params.tenant.collegeStatus,
      grants: params.tenant.grants,
      permission: "college.membership.decide",
    });
    if (!canSuspend) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "Membership suspension requires college.membership.decide permission.",
        status: 403,
      });
    }
    await params.supabase
      .from("college_memberships")
      .update({ status: "suspended" })
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", report.target_id);
  }

  const nextStatus = params.action === "dismiss_report" ? "dismissed" : "resolved_action_taken";
  await params.supabase
    .from("reports")
    .update({
      status: nextStatus,
      reviewed_by: params.tenant.userId,
      reviewed_at: new Date().toISOString(),
    })
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.reportId);

  await params.supabase.from("moderation_actions").insert({
    college_id: params.tenant.collegeId,
    moderator_id: params.tenant.userId,
    target_type: report.target_type,
    target_id: report.target_id,
    action: params.action,
    reason: params.reason,
  });

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: `moderation.${params.action}`,
    targetType: "report",
    targetId: params.reportId,
    requestId: params.requestId,
    metadataSafe: { targetType: report.target_type as string },
  });

  return { reportId: params.reportId, status: nextStatus };
}
