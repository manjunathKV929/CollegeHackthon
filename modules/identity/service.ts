import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { ApiError } from "@/lib/http/errors";
import { hashOpaqueToken } from "@/lib/security/tokens";
import { recordAuditLog } from "@/modules/authorization/service";

export interface MePayload {
  user: {
    id: string;
    email: string | null;
  };
  profile: {
    displayName: string;
    bio: string;
    skills: string[];
    interests: string[];
    portfolioUrl: string | null;
    linkedinUrl: string | null;
    githubUrl: string | null;
    avatarPath: string | null;
  };
  memberships: Array<{
    id: string;
    collegeId: string;
    collegeName: string;
    collegeSlug: string;
    collegeStatus: string;
    membershipType: string;
    status: string;
  }>;
  isPlatformOperator: boolean;
}

export async function getMeProfileAndMemberships(
  supabase: SupabaseClient,
  user: User
): Promise<MePayload> {
  const [
    { data: profileRow, error: profileError },
    { data: membershipRows, error: memError },
    { data: operatorRow },
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "display_name, bio, skills, interests, portfolio_url, linkedin_url, github_url, avatar_path"
      )
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("college_memberships")
      .select("id, college_id, membership_type, status, colleges(name, slug, status)")
      .eq("user_id", user.id),
    supabase
      .from("platform_operators")
      .select("status")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle(),
  ]);

  if (profileError || memError) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load account details.",
      status: 500,
    });
  }

  const memberships = (membershipRows ?? []).map((row) => {
    const rawCollege = row.colleges as
      | { name: string; slug: string; status: string }
      | Array<{ name: string; slug: string; status: string }>
      | null;
    const college = Array.isArray(rawCollege) ? rawCollege[0] : rawCollege;
    return {
      id: row.id as string,
      collegeId: row.college_id as string,
      collegeName: college?.name ?? "Unknown College",
      collegeSlug: college?.slug ?? "",
      collegeStatus: college?.status ?? "pending",
      membershipType: row.membership_type as string,
      status: row.status as string,
    };
  });

  return {
    user: {
      id: user.id,
      email: user.email ?? null,
    },
    profile: {
      displayName: (profileRow?.display_name as string | undefined) ?? "",
      bio: (profileRow?.bio as string | undefined) ?? "",
      skills: (profileRow?.skills as string[] | undefined) ?? [],
      interests: (profileRow?.interests as string[] | undefined) ?? [],
      portfolioUrl: (profileRow?.portfolio_url as string | null | undefined) ?? null,
      linkedinUrl: (profileRow?.linkedin_url as string | null | undefined) ?? null,
      githubUrl: (profileRow?.github_url as string | null | undefined) ?? null,
      avatarPath: (profileRow?.avatar_path as string | null | undefined) ?? null,
    },
    memberships,
    isPlatformOperator: Boolean(operatorRow),
  };
}

export async function updateOwnProfile(params: {
  supabase: SupabaseClient;
  userId: string;
  input: {
    displayName?: string;
    bio?: string;
    skills?: string[];
    interests?: string[];
    portfolioUrl?: string | null;
    linkedinUrl?: string | null;
    githubUrl?: string | null;
  };
}): Promise<void> {
  const updates: Record<string, unknown> = {};
  if (params.input.displayName !== undefined) updates.display_name = params.input.displayName;
  if (params.input.bio !== undefined) updates.bio = params.input.bio;
  if (params.input.skills !== undefined) updates.skills = params.input.skills;
  if (params.input.interests !== undefined) updates.interests = params.input.interests;
  if (params.input.portfolioUrl !== undefined) updates.portfolio_url = params.input.portfolioUrl;
  if (params.input.linkedinUrl !== undefined) updates.linkedin_url = params.input.linkedinUrl;
  if (params.input.githubUrl !== undefined) updates.github_url = params.input.githubUrl;

  if (Object.keys(updates).length === 0) {
    return;
  }

  const { error } = await params.supabase.from("profiles").update(updates).eq("id", params.userId);

  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to update profile.",
      status: 500,
    });
  }
}

export async function acceptInvitationWithToken(params: {
  adminClient: SupabaseClient;
  user: User;
  rawToken: string;
  requestId: string;
}): Promise<{ collegeId: string; membershipStatus: string }> {
  const tokenHash = hashOpaqueToken(params.rawToken);
  const userEmail = params.user.email?.trim().toLowerCase() ?? "";

  if (!userEmail) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Sign in with an institutional email address to accept invitations.",
      status: 403,
    });
  }

  if (typeof params.adminClient.rpc === "function") {
    const { data: rpcRows, error: rpcErr } = await params.adminClient.rpc(
      "accept_college_invitation",
      {
        p_token_hash: tokenHash,
        p_user_id: params.user.id,
        p_user_email: userEmail,
      }
    );

    if (rpcErr) {
      const msg = rpcErr.message ?? "";
      if (msg.includes("INVITATION_NOT_FOUND")) {
        throw new ApiError({
          code: "NOT_FOUND",
          message: "Invitation token is invalid or unavailable.",
          status: 404,
        });
      }
      if (msg.includes("INVITATION_ALREADY_ACCEPTED")) {
        throw new ApiError({
          code: "CONFLICT",
          message: "This invitation has already been accepted.",
          status: 409,
        });
      }
      if (msg.includes("INVITATION_EXPIRED")) {
        throw new ApiError({
          code: "CONFLICT",
          message: "This invitation has expired.",
          status: 409,
        });
      }
      if (msg.includes("INVITATION_EMAIL_MISMATCH")) {
        throw new ApiError({
          code: "FORBIDDEN",
          message: "Sign in with the invited institutional email address to accept.",
          status: 403,
        });
      }
      if (msg.includes("COLLEGE_NOT_VERIFIED")) {
        throw new ApiError({
          code: "FORBIDDEN",
          message: "This institution is not currently verified for membership.",
          status: 403,
        });
      }
      if (msg.includes("MEMBER_SUSPENDED_OR_REVOKED")) {
        throw new ApiError({
          code: "FORBIDDEN",
          message: "Suspended or revoked memberships cannot be reactivated via invitation.",
          status: 403,
        });
      }
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Unable to accept invitation.",
        status: 500,
      });
    }

    const row = (Array.isArray(rpcRows) ? rpcRows[0] : rpcRows) as
      { college_id: string; membership_status: string; intended_role: string } | undefined;

    if (!row) {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Invitation acceptance returned no membership state.",
        status: 500,
      });
    }

    await recordAuditLog({
      supabase: params.adminClient,
      collegeId: row.college_id,
      actorId: params.user.id,
      action: "invitation.accepted",
      targetType: "invitation",
      targetId: row.college_id,
      requestId: params.requestId,
      metadataSafe: {
        intendedRole: row.intended_role,
      },
    });

    return { collegeId: row.college_id, membershipStatus: row.membership_status };
  }

  // Fallback path for mocked unit tests without .rpc()
  const { data: invitation, error: invError } = await params.adminClient
    .from("invitations")
    .select(
      "id, college_id, email_normalized, intended_role, membership_type, expires_at, accepted_at"
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (invError || !invitation) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Invitation token is invalid or unavailable.",
      status: 404,
    });
  }

  if (invitation.accepted_at) {
    throw new ApiError({
      code: "CONFLICT",
      message: "This invitation has already been accepted.",
      status: 409,
    });
  }

  if (new Date(invitation.expires_at as string).getTime() <= Date.now()) {
    throw new ApiError({
      code: "CONFLICT",
      message: "This invitation has expired.",
      status: 409,
    });
  }

  if (userEmail !== invitation.email_normalized) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Sign in with the invited institutional email address to accept.",
      status: 403,
    });
  }

  const collegeId = invitation.college_id as string;

  const { data: college, error: collegeErr } = await params.adminClient
    .from("colleges")
    .select("id, status")
    .eq("id", collegeId)
    .maybeSingle();

  if (collegeErr || !college || college.status !== "verified") {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "This institution is not currently verified for membership.",
      status: 403,
    });
  }

  const { data: existingMem } = await params.adminClient
    .from("college_memberships")
    .select("status")
    .eq("college_id", collegeId)
    .eq("user_id", params.user.id)
    .maybeSingle();

  if (existingMem && (existingMem.status === "suspended" || existingMem.status === "revoked")) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Suspended or revoked memberships cannot be reactivated via invitation.",
      status: 403,
    });
  }

  // Claim invitation BEFORE creating/updating membership
  const { data: updatedInv, error: acceptErr } = await params.adminClient
    .from("invitations")
    .update({
      accepted_at: new Date().toISOString(),
      accepted_by: params.user.id,
    })
    .eq("id", invitation.id)
    .is("accepted_at", null)
    .select("id")
    .maybeSingle();

  if (acceptErr || !updatedInv) {
    throw new ApiError({
      code: "CONFLICT",
      message: "Invitation could not be finalized because it was already accepted.",
      status: 409,
    });
  }

  const { error: memError } = await params.adminClient.from("college_memberships").upsert(
    {
      college_id: collegeId,
      user_id: params.user.id,
      membership_type: invitation.membership_type,
      status: "active",
      approved_by: params.user.id,
      approved_at: new Date().toISOString(),
    },
    { onConflict: "college_id,user_id" }
  );

  if (memError) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Failed to activate college membership.",
      status: 500,
    });
  }

  const { data: roleRow } = await params.adminClient
    .from("roles")
    .select("id, scope_type")
    .is("college_id", null)
    .eq("name", invitation.intended_role)
    .maybeSingle();

  if (roleRow) {
    const { error: roleErr } = await params.adminClient.from("user_role_assignments").insert({
      college_id: collegeId,
      user_id: params.user.id,
      role_id: roleRow.id,
      scope_type: roleRow.scope_type === "platform" ? "college" : roleRow.scope_type,
      granted_by: params.user.id,
    });
    if (roleErr && roleErr.code !== "23505") {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Failed to assign institutional role.",
        status: 500,
      });
    }
  }

  await recordAuditLog({
    supabase: params.adminClient,
    collegeId,
    actorId: params.user.id,
    action: "invitation.accepted",
    targetType: "invitation",
    targetId: invitation.id as string,
    requestId: params.requestId,
    metadataSafe: {
      intendedRole: invitation.intended_role as string,
    },
  });

  return { collegeId, membershipStatus: "active" };
}
