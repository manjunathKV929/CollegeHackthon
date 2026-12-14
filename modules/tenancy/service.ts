import "server-only";
import dns from "node:dns/promises";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isSupabaseAdminConfigured } from "@/lib/env.server";
import { ApiError } from "@/lib/http/errors";
import {
  generateOpaqueToken,
  hashInstitutionalIdentifier,
  hashOpaqueToken,
} from "@/lib/security/tokens";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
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
    const domainWriter = isSupabaseAdminConfigured()
      ? createSupabaseAdminClient()
      : params.supabase;
    const { error: domErr } = await domainWriter.from("college_domains").insert({
      college_id: college.id,
      domain: params.input.initialDomain,
      status: "pending",
    });

    if (domErr) {
      throw new ApiError({
        code: domErr.code === "23505" ? "CONFLICT" : "INTERNAL_ERROR",
        message:
          domErr.code === "23505"
            ? "This initial domain is already registered."
            : "Unable to register initial college domain.",
        status: domErr.code === "23505" ? 409 : 500,
      });
    }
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
  userEmail?: string | null;
  emailConfirmed?: boolean;
  requestId: string;
  input: {
    collegeSlug: string;
    membershipType: "student" | "faculty";
    studentNumber?: string;
    program?: string;
    academicYear?: string;
  };
}): Promise<{ id: string; collegeId: string; status: string }> {
  // Lookup verified college by slug & signup_policy via server admin lookup
  const { data: college, error: collegeErr } = await params.adminClient
    .from("colleges")
    .select("id, status, signup_policy")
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

  const signupPolicy = (college.signup_policy as string | undefined) ?? "invitation_only";
  if (signupPolicy === "invitation_only") {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "This college only accepts members via institutional invitation.",
      status: 403,
    });
  }

  if (params.emailConfirmed === false) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Please verify your email address before requesting college access.",
      status: 403,
    });
  }

  const normalizedEmail = params.userEmail?.trim().toLowerCase() ?? "";
  const emailDomain = normalizedEmail.includes("@") ? normalizedEmail.split("@")[1] : "";
  if (!emailDomain) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "An institutional email address is required to request membership.",
      status: 403,
    });
  }

  const { data: verifiedDomain } = await params.adminClient
    .from("college_domains")
    .select("id")
    .eq("college_id", college.id)
    .eq("domain", emailDomain)
    .eq("status", "verified")
    .maybeSingle();

  if (!verifiedDomain) {
    throw new ApiError({
      code: "FORBIDDEN",
      message:
        signupPolicy === "both"
          ? "Your email domain is not verified for this college. Please accept an institutional invitation instead."
          : "Your email domain is not verified for self-service access to this college.",
      status: 403,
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

const MEMBERSHIP_TRANSITIONS: Record<string, readonly string[]> = {
  pending: ["approve", "reject", "revoke"],
  active: ["suspend", "revoke"],
  suspended: ["reactivate", "revoke"],
  rejected: [],
  revoked: [],
};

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

  const currentStatus = target.status as string;
  const allowedDecisions = MEMBERSHIP_TRANSITIONS[currentStatus] ?? [];
  if (!allowedDecisions.includes(params.decision)) {
    throw new ApiError({
      code: "CONFLICT",
      message: `Cannot ${params.decision} a membership currently in '${currentStatus}' state.`,
      status: 409,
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

  if (params.decision === "approve" || params.decision === "reactivate") {
    const roleName =
      params.assignedRole ??
      (target.membership_type === "faculty"
        ? "faculty"
        : target.membership_type === "admin"
          ? "college_admin"
          : "student");

    const { data: roleRow } = await params.supabase
      .from("roles")
      .select("id")
      .is("college_id", null)
      .eq("name", roleName)
      .eq("scope_type", "college")
      .maybeSingle();

    if (roleRow) {
      const { error: grantErr } = await params.supabase.from("user_role_assignments").insert({
        college_id: params.tenant.collegeId,
        user_id: target.user_id,
        role_id: roleRow.id,
        scope_type: "college",
        granted_by: params.tenant.userId,
      });

      if (grantErr && grantErr.code !== "23505") {
        throw new ApiError({
          code: "INTERNAL_ERROR",
          message: "Unable to assign member role.",
          status: 500,
        });
      }
    }
  } else if (nextStatus === "revoked" || nextStatus === "suspended") {
    const { error: revokeErr } = await params.supabase
      .from("user_role_assignments")
      .update({ revoked_at: new Date().toISOString() })
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", target.user_id)
      .is("revoked_at", null);

    if (revokeErr) {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Unable to revoke member role grants.",
        status: 500,
      });
    }

    if (isSupabaseAdminConfigured()) {
      const adminClient = createSupabaseAdminClient();
      const { data: remainingActive } = await adminClient
        .from("college_memberships")
        .select("id")
        .eq("user_id", target.user_id)
        .eq("status", "active")
        .limit(1);
      if (!remainingActive || remainingActive.length === 0) {
        await adminClient.auth.admin.signOut(target.user_id as string);
      }
    }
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

export type DnsTxtResolver = (hostname: string) => Promise<string[][]>;

async function verifyAuthoritativeDnsTxt(params: {
  domain: string;
  expectedHash: string;
  dnsTxtResolver?: DnsTxtResolver;
}): Promise<boolean> {
  const resolver = params.dnsTxtResolver ?? dns.resolveTxt;
  const verificationHost = `_campusly-verify.${params.domain}`;

  let txtRecords: string[][];
  try {
    txtRecords = await resolver(verificationHost);
  } catch {
    return false;
  }

  for (const chunks of txtRecords) {
    const joined = chunks.join("").trim();
    const tokenCandidate = joined.startsWith("campusly-verification=")
      ? joined.slice("campusly-verification=".length).trim()
      : joined;
    if (tokenCandidate && hashOpaqueToken(tokenCandidate) === params.expectedHash) {
      return true;
    }
  }

  return false;
}

export async function manageDomainVerification(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  requestId: string;
  dnsTxtResolver?: DnsTxtResolver;
  input: {
    domain: string;
    action: "issue_challenge" | "confirm_verification";
    challengeToken?: string;
  };
}): Promise<{
  domain: string;
  status: string;
  challengeToken?: string;
  dnsRecordHost?: string;
  dnsRecordValue?: string;
}> {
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
      dnsRecordHost: `_campusly-verify.${params.input.domain}`,
      dnsRecordValue: `campusly-verification=${rawChallenge}`,
    };
  }

  const { data: domainRow, error: lookupErr } = await params.supabase
    .from("college_domains")
    .select("id, verification_token_hash")
    .eq("college_id", params.tenant.collegeId)
    .eq("domain", params.input.domain)
    .maybeSingle();

  if (lookupErr || !domainRow || !domainRow.verification_token_hash) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "No active domain verification challenge exists for this domain.",
      status: 403,
    });
  }

  if (
    params.input.challengeToken &&
    hashOpaqueToken(params.input.challengeToken) !== domainRow.verification_token_hash
  ) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Submitted challenge token does not match the active domain challenge.",
      status: 403,
    });
  }

  const dnsVerified = await verifyAuthoritativeDnsTxt({
    domain: params.input.domain,
    expectedHash: domainRow.verification_token_hash as string,
    dnsTxtResolver: params.dnsTxtResolver,
  });

  if (!dnsVerified) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: `DNS TXT verification failed. Publish TXT record _campusly-verify.${params.input.domain} before confirming.`,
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
