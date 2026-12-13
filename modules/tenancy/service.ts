import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/http/errors";
import {
  generateOpaqueToken,
  hashInstitutionalIdentifier,
  hashOpaqueToken,
} from "@/lib/security/tokens";
import { recordAuditLog, type TenantContext } from "@/modules/authorization/service";

export async function createCollegeApplication(params: {
  supabase: SupabaseClient;
  userId: string;
  requestId: string;
  input: {
    name: string;
    slug: string;
    officialWebsite?: string;
    address?: string;
    timezone: string;
    initialDomain?: string;
  };
}): Promise<{ id: string; slug: string; status: string }> {
  const { data: college, error } = await params.supabase
    .from("colleges")
    .insert({
      name: params.input.name,
      slug: params.input.slug,
      official_website: params.input.officialWebsite ?? null,
      address: params.input.address ?? null,
      timezone: params.input.timezone,
      status: "pending",
      created_by: params.userId,
    })
    .select("id, slug, status")
    .single();

  if (error || !college) {
    if (error?.code === "23505") {
      throw new ApiError({
        code: "CONFLICT",
        message: "A college with this slug already exists.",
        status: 409,
      });
    }
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to submit college application.",
      status: 500,
    });
  }

  if (params.input.initialDomain) {
    await params.supabase.from("college_domains").insert({
      college_id: college.id,
      domain: params.input.initialDomain,
      status: "pending",
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: college.id as string,
    actorId: params.userId,
    action: "college.application.submitted",
    targetType: "college",
    targetId: college.id as string,
    requestId: params.requestId,
  });

  return {
    id: college.id as string,
    slug: college.slug as string,
    status: college.status as string,
  };
}

export async function decideCollegeApplication(params: {
  adminClient: SupabaseClient;
  operatorId: string;
  collegeId: string;
  decision: "verify" | "reject" | "suspend";
  reason?: string;
  requestId: string;
}): Promise<{ id: string; status: string }> {
  const { data: existing, error: fetchErr } = await params.adminClient
    .from("colleges")
    .select("id, status, created_by")
    .eq("id", params.collegeId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "College application not found.",
      status: 404,
    });
  }

  const nextStatus =
    params.decision === "verify"
      ? "verified"
      : params.decision === "reject"
        ? "rejected"
        : "suspended";

  const { data: updated, error: updErr } = await params.adminClient
    .from("colleges")
    .update({
      status: nextStatus,
      verified_by: params.decision === "verify" ? params.operatorId : null,
      verified_at: params.decision === "verify" ? new Date().toISOString() : null,
    })
    .eq("id", params.collegeId)
    .select("id, status")
    .single();

  if (updErr || !updated) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to update college verification status.",
      status: 500,
    });
  }

  // On verification, grant initial college_admin membership + role to the founding applicant
  if (params.decision === "verify" && existing.created_by) {
    await params.adminClient.from("college_memberships").upsert(
      {
        college_id: params.collegeId,
        user_id: existing.created_by,
        membership_type: "admin",
        status: "active",
        approved_by: params.operatorId,
        approved_at: new Date().toISOString(),
      },
      { onConflict: "college_id,user_id" }
    );

    const { data: adminRole } = await params.adminClient
      .from("roles")
      .select("id")
      .is("college_id", null)
      .eq("name", "college_admin")
      .eq("scope_type", "college")
      .maybeSingle();

    if (adminRole) {
      await params.adminClient.from("user_role_assignments").insert({
        college_id: params.collegeId,
        user_id: existing.created_by,
        role_id: adminRole.id,
        scope_type: "college",
        granted_by: params.operatorId,
      });
    }
  }

  await recordAuditLog({
    supabase: params.adminClient,
    collegeId: params.collegeId,
    actorId: params.operatorId,
    action: `college.${params.decision}`,
    targetType: "college",
    targetId: params.collegeId,
    requestId: params.requestId,
    metadataSafe: {
      previousStatus: existing.status as string,
      nextStatus,
      reasonProvided: Boolean(params.reason),
    },
  });

  return { id: updated.id as string, status: updated.status as string };
}

export async function requestCollegeMembership(params: {
  supabase: SupabaseClient;
  adminClient: SupabaseClient;
  userId: string;
  requestId: string;
  input: {
    collegeSlug: string;
    membershipType: "student" | "faculty";
    studentNumber?: string;
    program?: string;
    academicYear?: string;
  };
}): Promise<{ id: string; collegeId: string; status: string }> {
  // Lookup verified college by slug via server admin lookup (returns only id/status, never private records)
  const { data: college, error: collegeErr } = await params.adminClient
    .from("colleges")
    .select("id, status")
    .eq("slug", params.input.collegeSlug)
    .eq("status", "verified")
    .maybeSingle();

  if (collegeErr || !college) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Verified college was not found.",
      status: 404,
    });
  }

  const studentNumberHash = params.input.studentNumber
    ? hashInstitutionalIdentifier(college.id as string, params.input.studentNumber)
    : null;

  const { data: membership, error: insertErr } = await params.supabase
    .from("college_memberships")
    .insert({
      college_id: college.id,
      user_id: params.userId,
      membership_type: params.input.membershipType,
      status: "pending",
      student_number_hash: studentNumberHash,
      program: params.input.program ?? null,
      academic_year: params.input.academicYear ?? null,
    })
    .select("id, college_id, status")
    .single();

  if (insertErr || !membership) {
    if (insertErr?.code === "23505") {
      throw new ApiError({
        code: "CONFLICT",
        message: "A membership request or record already exists for this college.",
        status: 409,
      });
    }
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to submit membership request.",
      status: 500,
    });
  }

  return {
    id: membership.id as string,
    collegeId: membership.college_id as string,
    status: membership.status as string,
  };
}

export async function decideCollegeMembership(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  membershipId: string;
  decision: "approve" | "reject" | "suspend" | "reactivate" | "revoke";
  assignedRole?: "student" | "faculty" | "college_admin";
  reason?: string;
  requestId: string;
}): Promise<{ id: string; status: string }> {
  // Enforce same-college scoping strictly in the query
  const { data: target, error: targetErr } = await params.supabase
    .from("college_memberships")
    .select("id, college_id, user_id, membership_type, status")
    .eq("id", params.membershipId)
    .eq("college_id", params.tenant.collegeId)
    .maybeSingle();

  if (targetErr || !target) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Membership record not found in your college.",
      status: 404,
    });
  }

  const nextStatus =
    params.decision === "approve" || params.decision === "reactivate"
      ? "active"
      : params.decision === "reject"
        ? "rejected"
        : params.decision === "suspend"
          ? "suspended"
          : "revoked";

  const { data: updated, error: updErr } = await params.supabase
    .from("college_memberships")
    .update({
      status: nextStatus,
      approved_by: nextStatus === "active" ? params.tenant.userId : undefined,
      approved_at: nextStatus === "active" ? new Date().toISOString() : undefined,
    })
    .eq("id", params.membershipId)
    .eq("college_id", params.tenant.collegeId)
    .select("id, status")
    .single();

  if (updErr || !updated) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to update membership status.",
      status: 500,
    });
  }

  if (params.decision === "approve") {
    const roleName =
      params.assignedRole ?? (target.membership_type === "faculty" ? "faculty" : "student");

    const { data: roleRow } = await params.supabase
      .from("roles")
      .select("id")
      .is("college_id", null)
      .eq("name", roleName)
      .eq("scope_type", "college")
      .maybeSingle();

    if (roleRow) {
      await params.supabase.from("user_role_assignments").insert({
        college_id: params.tenant.collegeId,
        user_id: target.user_id,
        role_id: roleRow.id,
        scope_type: "college",
        granted_by: params.tenant.userId,
      });
    }
  } else if (nextStatus === "revoked" || nextStatus === "suspended") {
    await params.supabase
      .from("user_role_assignments")
      .update({ revoked_at: new Date().toISOString() })
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", target.user_id)
      .is("revoked_at", null);
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: `membership.${params.decision}`,
    targetType: "college_membership",
    targetId: params.membershipId,
    requestId: params.requestId,
    metadataSafe: {
      previousStatus: target.status as string,
      nextStatus,
      reasonProvided: Boolean(params.reason),
    },
  });

  return { id: updated.id as string, status: updated.status as string };
}

export async function createCollegeInvitation(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  requestId: string;
  input: {
    email: string;
    membershipType: "student" | "faculty" | "staff" | "admin";
    intendedRole: "student" | "faculty" | "college_admin";
    expiresInDays: number;
  };
}): Promise<{ id: string; rawToken: string; expiresAt: string }> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashOpaqueToken(rawToken);
  const expiresAt = new Date(
    Date.now() + params.input.expiresInDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data: invitation, error } = await params.supabase
    .from("invitations")
    .insert({
      college_id: params.tenant.collegeId,
      email_normalized: params.input.email.trim().toLowerCase(),
      intended_role: params.input.intendedRole,
      membership_type: params.input.membershipType,
      token_hash: tokenHash,
      expires_at: expiresAt,
      created_by: params.tenant.userId,
    })
    .select("id, expires_at")
    .single();

  if (error || !invitation) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to create invitation.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "invitation.created",
    targetType: "invitation",
    targetId: invitation.id as string,
    requestId: params.requestId,
    metadataSafe: {
      intendedRole: params.input.intendedRole,
      membershipType: params.input.membershipType,
    },
  });

  return {
    id: invitation.id as string,
    rawToken,
    expiresAt: invitation.expires_at as string,
  };
}

export async function manageDomainVerification(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  requestId: string;
  input: {
    domain: string;
    action: "issue_challenge" | "confirm_verification";
    challengeToken?: string;
  };
}): Promise<{ domain: string; status: string; challengeToken?: string }> {
  if (params.input.action === "issue_challenge") {
    const rawChallenge = generateOpaqueToken(24);
    const tokenHash = hashOpaqueToken(rawChallenge);

    const { error } = await params.supabase.from("college_domains").upsert(
      {
        college_id: params.tenant.collegeId,
        domain: params.input.domain,
        verification_token_hash: tokenHash,
        status: "pending",
      },
      { onConflict: "college_id,domain" }
    );

    if (error) {
      throw new ApiError({
        code: "CONFLICT",
        message: "Unable to register domain verification challenge.",
        status: 409,
      });
    }

    await recordAuditLog({
      supabase: params.supabase,
      collegeId: params.tenant.collegeId,
      actorId: params.tenant.userId,
      action: "college_domain.challenge_issued",
      targetType: "college_domain",
      targetId: params.input.domain,
      requestId: params.requestId,
    });

    return {
      domain: params.input.domain,
      status: "pending",
      challengeToken: rawChallenge,
    };
  }

  if (!params.input.challengeToken) {
    throw new ApiError({
      code: "VALIDATION_ERROR",
      message: "Verification token is required to confirm domain ownership.",
      status: 422,
    });
  }

  const submittedHash = hashOpaqueToken(params.input.challengeToken);
  const { data: domainRow, error: lookupErr } = await params.supabase
    .from("college_domains")
    .select("id, verification_token_hash")
    .eq("college_id", params.tenant.collegeId)
    .eq("domain", params.input.domain)
    .maybeSingle();

  if (lookupErr || !domainRow || domainRow.verification_token_hash !== submittedHash) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Domain verification challenge did not match.",
      status: 403,
    });
  }

  const { error: verifyErr } = await params.supabase
    .from("college_domains")
    .update({
      status: "verified",
      verified_at: new Date().toISOString(),
    })
    .eq("id", domainRow.id)
    .eq("college_id", params.tenant.collegeId);

  if (verifyErr) {
    throw new ApiError({
      code: "CONFLICT",
      message: "Domain is already verified by another institution.",
      status: 409,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "college_domain.verified",
    targetType: "college_domain",
    targetId: params.input.domain,
    requestId: params.requestId,
  });

  return { domain: params.input.domain, status: "verified" };
}
