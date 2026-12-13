import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/http/errors";
import { encodeCursor, type CursorPayload } from "@/lib/http/pagination";
import type { TenantContext } from "@/modules/authorization/service";
import { NOTIFICATION_CATEGORIES } from "@/modules/notifications/schemas";

export interface NotificationRecord {
  id: string;
  type: string;
  entityType: string;
  entityId: string;
  payloadSafe: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPreferenceRecord {
  channel: string;
  category: string;
  enabled: boolean;
}

export async function listMyNotifications(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  limit: number;
  cursor: CursorPayload | null;
}): Promise<{ items: NotificationRecord[]; nextCursor: string | null }> {
  let query = params.supabase
    .from("notifications")
    .select("id, type, entity_type, entity_id, payload_safe, read_at, created_at")
    .eq("college_id", params.tenant.collegeId)
    .eq("user_id", params.tenant.userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(params.limit + 1);

  if (params.cursor) {
    query = query.or(
      `created_at.lt.${params.cursor.createdAt},and(created_at.eq.${params.cursor.createdAt},id.lt.${params.cursor.id})`
    );
  }

  const { data, error } = await query;
  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load notifications.",
      status: 500,
    });
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const hasMore = rows.length > params.limit;
  const pageRows = hasMore ? rows.slice(0, params.limit) : rows;
  const items: NotificationRecord[] = pageRows.map((row) => ({
    id: row.id as string,
    type: row.type as string,
    entityType: row.entity_type as string,
    entityId: row.entity_id as string,
    payloadSafe: (row.payload_safe as Record<string, unknown>) ?? {},
    readAt: (row.read_at as string | null) ?? null,
    createdAt: row.created_at as string,
  }));

  const last = items[items.length - 1];
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
}

export async function markNotificationRead(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  notificationId: string;
}): Promise<{ id: string; readAt: string }> {
  const { data, error } = await params.supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("college_id", params.tenant.collegeId)
    .eq("user_id", params.tenant.userId)
    .eq("id", params.notificationId)
    .select("id, read_at")
    .maybeSingle();

  if (error || !data) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Notification not found.",
      status: 404,
    });
  }

  return { id: data.id as string, readAt: data.read_at as string };
}

export async function listNotificationPreferences(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
}): Promise<NotificationPreferenceRecord[]> {
  const { data, error } = await params.supabase
    .from("notification_preferences")
    .select("channel, category, enabled")
    .eq("college_id", params.tenant.collegeId)
    .eq("user_id", params.tenant.userId);

  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load notification preferences.",
      status: 500,
    });
  }

  const savedMap = new Map<string, boolean>();
  for (const row of data ?? []) {
    savedMap.set(`${row.channel}:${row.category}`, Boolean(row.enabled));
  }

  return NOTIFICATION_CATEGORIES.map((category) => ({
    channel: "in_app",
    category,
    enabled: savedMap.get(`in_app:${category}`) ?? true,
  }));
}

export async function updateNotificationPreference(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  input: { channel: "in_app" | "email"; category: string; enabled: boolean };
}): Promise<NotificationPreferenceRecord> {
  const { error } = await params.supabase.from("notification_preferences").upsert(
    {
      college_id: params.tenant.collegeId,
      user_id: params.tenant.userId,
      channel: params.input.channel,
      category: params.input.category,
      enabled: params.input.enabled,
    },
    { onConflict: "college_id,user_id,channel,category" }
  );

  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to update notification preference.",
      status: 500,
    });
  }

  return params.input;
}

/**
 * Fans out tenant-scoped in-app notifications while respecting recipient opt-outs.
 */
export async function dispatchTenantNotifications(params: {
  adminClient: SupabaseClient;
  collegeId: string;
  category: (typeof NOTIFICATION_CATEGORIES)[number];
  type: string;
  entityType: string;
  entityId: string;
  payloadSafe: Record<string, string | number | boolean | null>;
  audienceScope: "college" | "department" | "students_only" | "faculty_only";
  departmentId?: string | null;
  excludeUserId?: string;
}): Promise<void> {
  let memQuery = params.adminClient
    .from("college_memberships")
    .select("user_id")
    .eq("college_id", params.collegeId)
    .eq("status", "active");

  if (params.audienceScope === "students_only") {
    memQuery = memQuery.eq("membership_type", "student");
  } else if (params.audienceScope === "faculty_only") {
    memQuery = memQuery.in("membership_type", ["faculty", "staff", "admin"]);
  } else if (params.audienceScope === "department" && params.departmentId) {
    memQuery = memQuery.eq("department_id", params.departmentId);
  }

  const [{ data: members }, { data: optedOut }] = await Promise.all([
    memQuery,
    params.adminClient
      .from("notification_preferences")
      .select("user_id")
      .eq("college_id", params.collegeId)
      .eq("channel", "in_app")
      .eq("category", params.category)
      .eq("enabled", false),
  ]);

  const optedOutSet = new Set((optedOut ?? []).map((r) => r.user_id as string));
  const recipients = (members ?? [])
    .map((m) => m.user_id as string)
    .filter((uid) => uid !== params.excludeUserId && !optedOutSet.has(uid));

  if (recipients.length === 0) return;

  await params.adminClient.from("notifications").insert(
    recipients.map((uid) => ({
      college_id: params.collegeId,
      user_id: uid,
      type: params.type,
      entity_type: params.entityType,
      entity_id: params.entityId,
      payload_safe: params.payloadSafe,
    }))
  );
}
