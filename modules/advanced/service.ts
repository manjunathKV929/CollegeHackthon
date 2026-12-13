import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/http/errors";
import { generateOpaqueToken } from "@/lib/security/tokens";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import {
  assertCollegePermission,
  recordAuditLog,
  type TenantContext,
} from "@/modules/authorization/service";
import { buildIcsCalendar } from "@/modules/advanced/ics";
import {
  DEFAULT_TENANT_FEATURE_FLAGS,
  type TenantFeatureFlags,
  type TenantFeatureKey,
} from "@/modules/advanced/schemas";

export interface CertificateRecord {
  id: string;
  eventId: string;
  eventTitle: string;
  userId: string;
  registrationId: string;
  certificateCode: string;
  title: string;
  issuedAt: string;
  revokedAt: string | null;
}

export interface CoCurricularTranscript {
  college: { id: string; name: string; slug: string };
  generatedAt: string;
  clubMemberships: Array<{
    clubId: string;
    clubName: string;
    status: string;
    joinedAt: string | null;
  }>;
  attendedEvents: Array<{
    eventId: string;
    title: string;
    category: string;
    startsAt: string;
    checkedInAt: string;
  }>;
  certificates: CertificateRecord[];
}

export interface TeamPostRecord {
  id: string;
  eventId: string | null;
  eventTitle: string | null;
  creatorId: string;
  creatorName: string;
  title: string;
  description: string;
  neededRoles: string[];
  maxTeamSize: number;
  status: string;
  createdAt: string;
  myRequestStatus: string | null;
  incomingRequests: Array<{
    id: string;
    applicantId: string;
    applicantName: string;
    message: string;
    status: string;
    createdAt: string;
  }>;
}

export function normalizeFeatureFlags(raw: unknown): TenantFeatureFlags {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_TENANT_FEATURE_FLAGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    certificates_enabled:
      typeof obj.certificates_enabled === "boolean"
        ? obj.certificates_enabled
        : DEFAULT_TENANT_FEATURE_FLAGS.certificates_enabled,
    transcript_enabled:
      typeof obj.transcript_enabled === "boolean"
        ? obj.transcript_enabled
        : DEFAULT_TENANT_FEATURE_FLAGS.transcript_enabled,
    calendar_export_enabled:
      typeof obj.calendar_export_enabled === "boolean"
        ? obj.calendar_export_enabled
        : DEFAULT_TENANT_FEATURE_FLAGS.calendar_export_enabled,
    team_finder_enabled:
      typeof obj.team_finder_enabled === "boolean"
        ? obj.team_finder_enabled
        : DEFAULT_TENANT_FEATURE_FLAGS.team_finder_enabled,
  };
}

export async function getTenantFeatureFlags(params: {
  supabase: SupabaseClient;
  collegeId: string;
}): Promise<TenantFeatureFlags> {
  const { data, error } = await params.supabase
    .from("colleges")
    .select("feature_flags")
    .eq("id", params.collegeId)
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "College tenant not found.",
      status: 404,
    });
  }

  return normalizeFeatureFlags((data as { feature_flags?: unknown }).feature_flags);
}

export async function assertTenantFeatureEnabled(params: {
  supabase: SupabaseClient;
  collegeId: string;
  featureKey: TenantFeatureKey;
  label: string;
}): Promise<TenantFeatureFlags> {
  const flags = await getTenantFeatureFlags({
    supabase: params.supabase,
    collegeId: params.collegeId,
  });

  if (!flags[params.featureKey]) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: `${params.label} is not enabled for this college.`,
      status: 403,
    });
  }

  return flags;
}

export async function updateTenantFeatureFlags(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  updates: Partial<TenantFeatureFlags>;
  requestId: string;
}): Promise<TenantFeatureFlags> {
  assertCollegePermission(params.tenant, "college.update", { scopeType: "college" });

  const current = await getTenantFeatureFlags({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
  });
  const nextFlags: TenantFeatureFlags = {
    ...current,
    ...params.updates,
  };

  const { error } = await params.supabase
    .from("colleges")
    .update({ feature_flags: nextFlags })
    .eq("id", params.tenant.collegeId);

  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to update college feature flags.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "college.feature_flags_updated",
    targetType: "college",
    targetId: params.tenant.collegeId,
    requestId: params.requestId,
    metadataSafe: {
      certificates_enabled: nextFlags.certificates_enabled,
      transcript_enabled: nextFlags.transcript_enabled,
      calendar_export_enabled: nextFlags.calendar_export_enabled,
      team_finder_enabled: nextFlags.team_finder_enabled,
    },
  });

  return nextFlags;
}

function generateCertificateCode(): string {
  const raw = generateOpaqueToken(9)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
  return `CAMP-${raw.padEnd(10, "X")}`;
}

export async function issueCertificatesForEvent(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
  registrationIds?: string[];
  customTitle?: string;
  requestId: string;
}): Promise<{
  issuedCount: number;
  skippedCount: number;
  certificates: CertificateRecord[];
}> {
  await assertTenantFeatureEnabled({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    featureKey: "certificates_enabled",
    label: "Event certificates",
  });

  const { data: eventRow, error: eventErr } = await params.supabase
    .from("events")
    .select("id, college_id, club_id, department_id, title, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .maybeSingle();

  if (eventErr || !eventRow) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Event not found in this college.",
      status: 404,
    });
  }

  const scopes = [
    eventRow.club_id ? { scopeType: "club" as const, scopeId: eventRow.club_id as string } : null,
    eventRow.department_id
      ? { scopeType: "department" as const, scopeId: eventRow.department_id as string }
      : null,
    { scopeType: "college" as const },
  ].filter((s): s is NonNullable<typeof s> => s !== null);

  const authorized = scopes.some(
    (targetScope) =>
      hasGrantedPermission({
        membershipStatus: params.tenant.membershipStatus,
        collegeStatus: params.tenant.collegeStatus,
        grants: params.tenant.grants,
        permission: "event.checkin",
        targetScope,
      }) ||
      hasGrantedPermission({
        membershipStatus: params.tenant.membershipStatus,
        collegeStatus: params.tenant.collegeStatus,
        grants: params.tenant.grants,
        permission: "event.approve",
        targetScope,
      })
  );

  if (!authorized) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "You do not have permission to issue certificates for this event.",
      status: 403,
    });
  }

  let attendanceQuery = params.supabase
    .from("event_attendance")
    .select("registration_id")
    .eq("college_id", params.tenant.collegeId)
    .eq("event_id", params.eventId);

  if (params.registrationIds && params.registrationIds.length > 0) {
    attendanceQuery = attendanceQuery.in("registration_id", params.registrationIds);
  }

  const { data: attendanceRows, error: attErr } = await attendanceQuery;
  if (attErr) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to query checked-in attendees.",
      status: 500,
    });
  }

  const checkedInIds = (attendanceRows ?? []).map((r) => r.registration_id as string);
  if (checkedInIds.length === 0) {
    throw new ApiError({
      code: "BAD_REQUEST",
      message: "No verified checked-in attendees found for certificate issuance.",
      status: 400,
    });
  }

  if (params.registrationIds && checkedInIds.length < params.registrationIds.length) {
    throw new ApiError({
      code: "BAD_REQUEST",
      message: "Certificates can only be issued to checked-in registrations.",
      status: 400,
    });
  }

  const { data: regRows } = await params.supabase
    .from("event_registrations")
    .select("id, user_id")
    .eq("college_id", params.tenant.collegeId)
    .eq("event_id", params.eventId)
    .in("id", checkedInIds);

  const { data: existingRows } = await params.supabase
    .from("event_certificates")
    .select("user_id")
    .eq("college_id", params.tenant.collegeId)
    .eq("event_id", params.eventId);

  const existingUsers = new Set((existingRows ?? []).map((r) => r.user_id as string));
  const title = params.customTitle ?? `${eventRow.title as string} Participation Certificate`;

  const toInsert = (regRows ?? [])
    .filter((reg) => !existingUsers.has(reg.user_id as string))
    .map((reg) => ({
      college_id: params.tenant.collegeId,
      event_id: params.eventId,
      user_id: reg.user_id as string,
      registration_id: reg.id as string,
      certificate_code: generateCertificateCode(),
      title,
      issued_by: params.tenant.userId,
    }));

  let insertedRows: Array<Record<string, unknown>> = [];
  if (toInsert.length > 0) {
    const { data, error: insErr } = await params.supabase
      .from("event_certificates")
      .insert(toInsert)
      .select(
        "id, event_id, user_id, registration_id, certificate_code, title, issued_at, revoked_at"
      );

    if (insErr) {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Unable to issue certificates.",
        status: 500,
      });
    }
    insertedRows = (data ?? []) as Array<Record<string, unknown>>;
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "certificate.issued",
    targetType: "event",
    targetId: params.eventId,
    requestId: params.requestId,
    metadataSafe: {
      issuedCount: insertedRows.length,
      skippedCount: (regRows ?? []).length - insertedRows.length,
    },
  });

  return {
    issuedCount: insertedRows.length,
    skippedCount: (regRows ?? []).length - insertedRows.length,
    certificates: insertedRows.map((row) => ({
      id: row.id as string,
      eventId: row.event_id as string,
      eventTitle: eventRow.title as string,
      userId: row.user_id as string,
      registrationId: row.registration_id as string,
      certificateCode: row.certificate_code as string,
      title: row.title as string,
      issuedAt: row.issued_at as string,
      revokedAt: (row.revoked_at as string | null) ?? null,
    })),
  };
}

export async function listMyCertificates(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
}): Promise<CertificateRecord[]> {
  await assertTenantFeatureEnabled({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    featureKey: "certificates_enabled",
    label: "Event certificates",
  });

  const { data: certRows, error } = await params.supabase
    .from("event_certificates")
    .select(
      "id, event_id, user_id, registration_id, certificate_code, title, issued_at, revoked_at"
    )
    .eq("college_id", params.tenant.collegeId)
    .eq("user_id", params.tenant.userId)
    .order("issued_at", { ascending: false })
    .limit(100);

  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load certificates.",
      status: 500,
    });
  }

  const eventIds = Array.from(new Set((certRows ?? []).map((r) => r.event_id as string)));
  const eventTitles = new Map<string, string>();
  if (eventIds.length > 0) {
    const { data: events } = await params.supabase
      .from("events")
      .select("id, title")
      .eq("college_id", params.tenant.collegeId)
      .in("id", eventIds);
    for (const ev of events ?? []) {
      eventTitles.set(ev.id as string, ev.title as string);
    }
  }

  return (certRows ?? []).map((row) => ({
    id: row.id as string,
    eventId: row.event_id as string,
    eventTitle: eventTitles.get(row.event_id as string) ?? (row.title as string),
    userId: row.user_id as string,
    registrationId: row.registration_id as string,
    certificateCode: row.certificate_code as string,
    title: row.title as string,
    issuedAt: row.issued_at as string,
    revokedAt: (row.revoked_at as string | null) ?? null,
  }));
}

export async function getStudentCoCurricularTranscript(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
}): Promise<CoCurricularTranscript> {
  await assertTenantFeatureEnabled({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    featureKey: "transcript_enabled",
    label: "Co-curricular transcript",
  });

  const [clubRes, regRes, certRes] = await Promise.all([
    params.supabase
      .from("club_memberships")
      .select("club_id, status, joined_at")
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", params.tenant.userId)
      .in("status", ["active", "left"]),
    params.supabase
      .from("event_registrations")
      .select("id, event_id")
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", params.tenant.userId),
    params.supabase
      .from("event_certificates")
      .select(
        "id, event_id, user_id, registration_id, certificate_code, title, issued_at, revoked_at"
      )
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", params.tenant.userId)
      .is("revoked_at", null)
      .order("issued_at", { ascending: false }),
  ]);

  const clubRows = clubRes.data ?? [];
  const clubIds = Array.from(new Set(clubRows.map((c) => c.club_id as string)));
  const clubNames = new Map<string, string>();
  if (clubIds.length > 0) {
    const { data: clubs } = await params.supabase
      .from("clubs")
      .select("id, name")
      .eq("college_id", params.tenant.collegeId)
      .in("id", clubIds);
    for (const c of clubs ?? []) {
      clubNames.set(c.id as string, c.name as string);
    }
  }

  const regIds = (regRes.data ?? []).map((r) => r.id as string);
  const attendedByRegId = new Map<string, string>();
  if (regIds.length > 0) {
    const { data: attRows } = await params.supabase
      .from("event_attendance")
      .select("registration_id, checked_in_at")
      .eq("college_id", params.tenant.collegeId)
      .in("registration_id", regIds);
    for (const att of attRows ?? []) {
      attendedByRegId.set(att.registration_id as string, att.checked_in_at as string);
    }
  }

  const attendedRegistrations = (regRes.data ?? []).filter((r) =>
    attendedByRegId.has(r.id as string)
  );
  const allEventIds = Array.from(
    new Set([
      ...attendedRegistrations.map((r) => r.event_id as string),
      ...(certRes.data ?? []).map((c) => c.event_id as string),
    ])
  );
  const eventMap = new Map<string, { title: string; category: string; startsAt: string }>();
  if (allEventIds.length > 0) {
    const { data: eventRows } = await params.supabase
      .from("events")
      .select("id, title, category, starts_at")
      .eq("college_id", params.tenant.collegeId)
      .in("id", allEventIds);
    for (const ev of eventRows ?? []) {
      eventMap.set(ev.id as string, {
        title: ev.title as string,
        category: ev.category as string,
        startsAt: ev.starts_at as string,
      });
    }
  }

  return {
    college: {
      id: params.tenant.collegeId,
      name: params.tenant.collegeName,
      slug: params.tenant.collegeSlug,
    },
    generatedAt: new Date().toISOString(),
    clubMemberships: clubRows.map((c) => ({
      clubId: c.club_id as string,
      clubName: clubNames.get(c.club_id as string) ?? "Campus Club",
      status: c.status as string,
      joinedAt: (c.joined_at as string | null) ?? null,
    })),
    attendedEvents: attendedRegistrations.map((r) => {
      const ev = eventMap.get(r.event_id as string);
      return {
        eventId: r.event_id as string,
        title: ev?.title ?? "Campus Event",
        category: ev?.category ?? "general",
        startsAt: ev?.startsAt ?? "",
        checkedInAt: attendedByRegId.get(r.id as string) ?? "",
      };
    }),
    certificates: (certRes.data ?? []).map((row) => ({
      id: row.id as string,
      eventId: row.event_id as string,
      eventTitle: eventMap.get(row.event_id as string)?.title ?? (row.title as string),
      userId: row.user_id as string,
      registrationId: row.registration_id as string,
      certificateCode: row.certificate_code as string,
      title: row.title as string,
      issuedAt: row.issued_at as string,
      revokedAt: (row.revoked_at as string | null) ?? null,
    })),
  };
}

export async function exportSingleEventIcs(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
}): Promise<{ filename: string; icsContent: string }> {
  await assertTenantFeatureEnabled({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    featureKey: "calendar_export_enabled",
    label: "Calendar export",
  });
  assertCollegePermission(params.tenant, "event.read", { scopeType: "college" });

  const { data: ev, error } = await params.supabase
    .from("events")
    .select("id, title, description, starts_at, ends_at, venue, online_url, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .maybeSingle();

  if (error || !ev) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Event not found in this college.",
      status: 404,
    });
  }

  const icsContent = buildIcsCalendar({
    calendarName: `${params.tenant.collegeName} Event`,
    collegeSlug: params.tenant.collegeSlug,
    events: [
      {
        id: ev.id as string,
        title: ev.title as string,
        description: (ev.description as string) ?? "",
        startsAt: ev.starts_at as string,
        endsAt: ev.ends_at as string,
        location: (ev.venue as string | null) ?? (ev.online_url as string | null) ?? null,
      },
    ],
  });

  return {
    filename: `campusly-event-${params.eventId}.ics`,
    icsContent,
  };
}

export async function exportMyEventsIcs(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
}): Promise<{ filename: string; icsContent: string }> {
  await assertTenantFeatureEnabled({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    featureKey: "calendar_export_enabled",
    label: "Calendar export",
  });
  assertCollegePermission(params.tenant, "event.read", { scopeType: "college" });

  const { data: regRows } = await params.supabase
    .from("event_registrations")
    .select("event_id")
    .eq("college_id", params.tenant.collegeId)
    .eq("user_id", params.tenant.userId)
    .eq("status", "registered");

  const eventIds = Array.from(new Set((regRows ?? []).map((r) => r.event_id as string)));
  let eventList: Array<{
    id: string;
    title: string;
    description: string;
    startsAt: string;
    endsAt: string;
    location: string | null;
  }> = [];

  if (eventIds.length > 0) {
    const { data: evRows } = await params.supabase
      .from("events")
      .select("id, title, description, starts_at, ends_at, venue, online_url")
      .eq("college_id", params.tenant.collegeId)
      .in("id", eventIds)
      .order("starts_at", { ascending: true });

    eventList = (evRows ?? []).map((ev) => ({
      id: ev.id as string,
      title: ev.title as string,
      description: (ev.description as string) ?? "",
      startsAt: ev.starts_at as string,
      endsAt: ev.ends_at as string,
      location: (ev.venue as string | null) ?? (ev.online_url as string | null) ?? null,
    }));
  }

  const icsContent = buildIcsCalendar({
    calendarName: `${params.tenant.collegeName} My Events`,
    collegeSlug: params.tenant.collegeSlug,
    events: eventList,
  });

  return {
    filename: `campusly-${params.tenant.collegeSlug}-events.ics`,
    icsContent,
  };
}

export async function listTeamPosts(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId?: string;
}): Promise<TeamPostRecord[]> {
  await assertTenantFeatureEnabled({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    featureKey: "team_finder_enabled",
    label: "Team finder",
  });

  let query = params.supabase
    .from("team_posts")
    .select(
      "id, event_id, creator_id, title, description, needed_roles, max_team_size, status, created_at"
    )
    .eq("college_id", params.tenant.collegeId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (params.eventId) {
    query = query.eq("event_id", params.eventId);
  }

  const { data: posts, error } = await query;
  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load team finder posts.",
      status: 500,
    });
  }

  const postList = posts ?? [];
  if (postList.length === 0) {
    return [];
  }

  const postIds = postList.map((p) => p.id as string);
  const eventIds = Array.from(
    new Set(
      postList.map((p) => p.event_id as string | null).filter((id): id is string => Boolean(id))
    )
  );

  const [{ data: requestRows }, { data: events }] = await Promise.all([
    params.supabase
      .from("team_join_requests")
      .select("id, team_post_id, applicant_id, message, status, created_at")
      .eq("college_id", params.tenant.collegeId)
      .in("team_post_id", postIds)
      .order("created_at", { ascending: false }),
    eventIds.length > 0
      ? params.supabase
          .from("events")
          .select("id, title")
          .eq("college_id", params.tenant.collegeId)
          .in("id", eventIds)
      : Promise.resolve({ data: [] }),
  ]);

  const userIds = Array.from(
    new Set([
      ...postList.map((p) => p.creator_id as string),
      ...(requestRows ?? []).map((r) => r.applicant_id as string),
    ])
  );
  const profileNames = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: profiles } = await params.supabase
      .from("profiles")
      .select("id, display_name")
      .in("id", userIds);
    for (const prof of profiles ?? []) {
      profileNames.set(prof.id as string, prof.display_name as string);
    }
  }

  const eventTitles = new Map<string, string>();
  for (const ev of events ?? []) {
    eventTitles.set(ev.id as string, ev.title as string);
  }

  return postList.map((post) => {
    const postId = post.id as string;
    const isCreator = post.creator_id === params.tenant.userId;
    const relatedRequests = (requestRows ?? []).filter((r) => r.team_post_id === postId);
    const myRequest = relatedRequests.find((r) => r.applicant_id === params.tenant.userId);

    return {
      id: postId,
      eventId: (post.event_id as string | null) ?? null,
      eventTitle: post.event_id ? (eventTitles.get(post.event_id as string) ?? null) : null,
      creatorId: post.creator_id as string,
      creatorName: profileNames.get(post.creator_id as string) ?? "Campus Member",
      title: post.title as string,
      description: post.description as string,
      neededRoles: (post.needed_roles as string[]) ?? [],
      maxTeamSize: post.max_team_size as number,
      status: post.status as string,
      createdAt: post.created_at as string,
      myRequestStatus: (myRequest?.status as string | undefined) ?? null,
      incomingRequests: isCreator
        ? relatedRequests.map((r) => ({
            id: r.id as string,
            applicantId: r.applicant_id as string,
            applicantName: profileNames.get(r.applicant_id as string) ?? "Campus Member",
            message: (r.message as string) ?? "",
            status: r.status as string,
            createdAt: r.created_at as string,
          }))
        : [],
    };
  });
}

export async function createTeamPost(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  input: {
    eventId?: string | null;
    title: string;
    description: string;
    neededRoles: string[];
    maxTeamSize: number;
  };
  requestId: string;
}): Promise<{ id: string; status: string }> {
  await assertTenantFeatureEnabled({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    featureKey: "team_finder_enabled",
    label: "Team finder",
  });

  if (params.input.eventId) {
    const { data: ev } = await params.supabase
      .from("events")
      .select("id")
      .eq("college_id", params.tenant.collegeId)
      .eq("id", params.input.eventId)
      .maybeSingle();
    if (!ev) {
      throw new ApiError({
        code: "NOT_FOUND",
        message: "Referenced event was not found in this college.",
        status: 404,
      });
    }
  }

  const { data, error } = await params.supabase
    .from("team_posts")
    .insert({
      college_id: params.tenant.collegeId,
      event_id: params.input.eventId ?? null,
      creator_id: params.tenant.userId,
      title: params.input.title,
      description: params.input.description,
      needed_roles: params.input.neededRoles,
      max_team_size: params.input.maxTeamSize,
      status: "open",
    })
    .select("id, status")
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to create team post.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "team_post.created",
    targetType: "team_post",
    targetId: data.id as string,
    requestId: params.requestId,
  });

  return {
    id: data.id as string,
    status: data.status as string,
  };
}

export async function updateTeamPostStatus(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  teamPostId: string;
  status: "open" | "closed";
  requestId: string;
}): Promise<{ id: string; status: string }> {
  await assertTenantFeatureEnabled({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    featureKey: "team_finder_enabled",
    label: "Team finder",
  });

  const { data: existing } = await params.supabase
    .from("team_posts")
    .select("id, creator_id")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.teamPostId)
    .maybeSingle();

  if (!existing) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Team post not found.",
      status: 404,
    });
  }

  const isModerator = hasGrantedPermission({
    membershipStatus: params.tenant.membershipStatus,
    collegeStatus: params.tenant.collegeStatus,
    grants: params.tenant.grants,
    permission: "social.moderate",
    targetScope: { scopeType: "college" },
  });

  if (existing.creator_id !== params.tenant.userId && !isModerator) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Only the team creator or a moderator can update this post.",
      status: 403,
    });
  }

  const { data, error } = await params.supabase
    .from("team_posts")
    .update({ status: params.status })
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.teamPostId)
    .select("id, status")
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to update team post.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "team_post.status_updated",
    targetType: "team_post",
    targetId: params.teamPostId,
    requestId: params.requestId,
    metadataSafe: { status: params.status },
  });

  return { id: data.id as string, status: data.status as string };
}

export async function applyToTeamPost(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  teamPostId: string;
  message: string;
  requestId: string;
}): Promise<{ id: string; status: string }> {
  await assertTenantFeatureEnabled({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    featureKey: "team_finder_enabled",
    label: "Team finder",
  });

  const { data: post } = await params.supabase
    .from("team_posts")
    .select("id, creator_id, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.teamPostId)
    .maybeSingle();

  if (!post) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Team post not found.",
      status: 404,
    });
  }

  if (post.creator_id === params.tenant.userId) {
    throw new ApiError({
      code: "BAD_REQUEST",
      message: "You cannot apply to your own team post.",
      status: 400,
    });
  }

  if (post.status !== "open") {
    throw new ApiError({
      code: "CONFLICT",
      message: "This team post is closed.",
      status: 409,
    });
  }

  const { data, error } = await params.supabase
    .from("team_join_requests")
    .insert({
      college_id: params.tenant.collegeId,
      team_post_id: params.teamPostId,
      applicant_id: params.tenant.userId,
      message: params.message,
      status: "pending",
    })
    .select("id, status")
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      throw new ApiError({
        code: "CONFLICT",
        message: "You have already submitted a join request for this team.",
        status: 409,
      });
    }
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to submit join request.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "team_join_request.created",
    targetType: "team_join_request",
    targetId: data.id as string,
    requestId: params.requestId,
  });

  return { id: data.id as string, status: data.status as string };
}

export async function decideTeamJoinRequest(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  teamPostId: string;
  joinRequestId: string;
  decision: "accepted" | "rejected";
  requestId: string;
}): Promise<{ id: string; status: string }> {
  await assertTenantFeatureEnabled({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    featureKey: "team_finder_enabled",
    label: "Team finder",
  });

  const { data: post } = await params.supabase
    .from("team_posts")
    .select("id, creator_id")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.teamPostId)
    .maybeSingle();

  if (!post) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Team post not found.",
      status: 404,
    });
  }

  if (post.creator_id !== params.tenant.userId) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Only the team creator can review join requests.",
      status: 403,
    });
  }

  const { data, error } = await params.supabase
    .from("team_join_requests")
    .update({
      status: params.decision,
      decided_by: params.tenant.userId,
      decided_at: new Date().toISOString(),
    })
    .eq("college_id", params.tenant.collegeId)
    .eq("team_post_id", params.teamPostId)
    .eq("id", params.joinRequestId)
    .eq("status", "pending")
    .select("id, status")
    .maybeSingle();

  if (error || !data) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Pending team join request not found.",
      status: 404,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "team_join_request.decided",
    targetType: "team_join_request",
    targetId: data.id as string,
    requestId: params.requestId,
    metadataSafe: { decision: params.decision },
  });

  return { id: data.id as string, status: data.status as string };
}
