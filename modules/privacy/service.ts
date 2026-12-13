import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/http/errors";
import { recordAuditLog, type TenantContext } from "@/modules/authorization/service";

export interface DeletionRequestRecord {
  id: string;
  status: string;
  reason: string;
  requestedAt: string;
  completedAt: string | null;
}

export async function exportOwnCampusData(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  requestId: string;
}): Promise<{
  exportedAt: string;
  college: { id: string; name: string; slug: string };
  profile: Record<string, unknown> | null;
  membership: Record<string, unknown> | null;
  clubMemberships: Array<Record<string, unknown>>;
  eventRegistrations: Array<Record<string, unknown>>;
  posts: Array<Record<string, unknown>>;
  notificationPreferences: Array<Record<string, unknown>>;
}> {
  const [profileRes, memRes, clubsRes, regsRes, postsRes, prefsRes] = await Promise.all([
    params.supabase
      .from("profiles")
      .select(
        "id, display_name, bio, skills, interests, portfolio_url, linkedin_url, github_url, profile_visibility, require_follow_approval, show_academic_info, show_clubs_and_events, created_at"
      )
      .eq("id", params.tenant.userId)
      .maybeSingle(),
    params.supabase
      .from("college_memberships")
      .select("id, membership_type, status, program, academic_year, created_at")
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", params.tenant.userId)
      .maybeSingle(),
    params.supabase
      .from("club_memberships")
      .select("club_id, status, joined_at, left_at")
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", params.tenant.userId),
    params.supabase
      .from("event_registrations")
      .select("id, event_id, status, registered_at, cancelled_at")
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", params.tenant.userId),
    params.supabase
      .from("posts")
      .select("id, post_type, body, visibility, status, created_at")
      .eq("college_id", params.tenant.collegeId)
      .eq("author_id", params.tenant.userId)
      .order("created_at", { ascending: false })
      .limit(200),
    params.supabase
      .from("notification_preferences")
      .select("channel, category, enabled")
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", params.tenant.userId),
  ]);

  const nowIso = new Date().toISOString();
  await params.supabase.from("data_export_requests").insert({
    college_id: params.tenant.collegeId,
    user_id: params.tenant.userId,
    status: "completed",
    completed_at: nowIso,
  });

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "privacy.data_exported",
    targetType: "user",
    targetId: params.tenant.userId,
    requestId: params.requestId,
  });

  return {
    exportedAt: nowIso,
    college: {
      id: params.tenant.collegeId,
      name: params.tenant.collegeName,
      slug: params.tenant.collegeSlug,
    },
    profile: (profileRes.data as Record<string, unknown> | null) ?? null,
    membership: (memRes.data as Record<string, unknown> | null) ?? null,
    clubMemberships: (clubsRes.data ?? []) as Array<Record<string, unknown>>,
    eventRegistrations: (regsRes.data ?? []) as Array<Record<string, unknown>>,
    posts: (postsRes.data ?? []) as Array<Record<string, unknown>>,
    notificationPreferences: (prefsRes.data ?? []) as Array<Record<string, unknown>>,
  };
}

export async function getActiveDeletionRequest(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
}): Promise<DeletionRequestRecord | null> {
  const { data } = await params.supabase
    .from("deletion_requests")
    .select("id, status, reason, requested_at, completed_at")
    .eq("college_id", params.tenant.collegeId)
    .eq("user_id", params.tenant.userId)
    .in("status", ["pending_review", "approved"])
    .maybeSingle();

  if (!data) return null;
  return {
    id: data.id as string,
    status: data.status as string,
    reason: (data.reason as string) ?? "",
    requestedAt: data.requested_at as string,
    completedAt: (data.completed_at as string | null) ?? null,
  };
}

export async function requestAccountDeletion(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  reason: string;
  requestId: string;
}): Promise<DeletionRequestRecord> {
  const { data, error } = await params.supabase
    .from("deletion_requests")
    .insert({
      college_id: params.tenant.collegeId,
      user_id: params.tenant.userId,
      reason: params.reason,
      status: "pending_review",
    })
    .select("id, status, reason, requested_at, completed_at")
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      throw new ApiError({
        code: "CONFLICT",
        message: "An active account deletion request is already pending.",
        status: 409,
      });
    }
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to submit account deletion request.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "privacy.deletion_requested",
    targetType: "deletion_request",
    targetId: data.id as string,
    requestId: params.requestId,
  });

  return {
    id: data.id as string,
    status: data.status as string,
    reason: (data.reason as string) ?? "",
    requestedAt: data.requested_at as string,
    completedAt: (data.completed_at as string | null) ?? null,
  };
}

export async function cancelAccountDeletion(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  requestId: string;
}): Promise<{ cancelled: boolean }> {
  const { data, error } = await params.supabase
    .from("deletion_requests")
    .update({ status: "cancelled" })
    .eq("college_id", params.tenant.collegeId)
    .eq("user_id", params.tenant.userId)
    .eq("status", "pending_review")
    .select("id")
    .maybeSingle();

  if (error || !data) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Pending deletion request not found.",
      status: 404,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "privacy.deletion_cancelled",
    targetType: "deletion_request",
    targetId: data.id as string,
    requestId: params.requestId,
  });

  return { cancelled: true };
}
