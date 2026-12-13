import Link from "next/link";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/domain/sign-out-button";
import { CampusFeed } from "@/components/domain/social/campus-feed";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listClubs } from "@/modules/clubs/service";
import { listFeed } from "@/modules/social/service";

export default async function CampusHomePage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Campus Workspace"
          description="Identity, verified college membership, and campus community."
          badge={<Badge tone="warning">Env Setup Required</Badge>}
          action={
            <Link href="/login" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Sign In
            </Link>
          }
        />

        <Alert
          tone="warning"
          title="Supabase environment variables are not configured"
          description="Copy .env.example to .env.local and configure your Supabase project or local Supabase instance to activate campus feed and tenant isolation."
        />
      </div>
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  let tenant;
  try {
    tenant = await resolveActiveTenantContext({ supabase, user });
  } catch {
    redirect("/onboarding");
  }

  const canAccessAdmin = (
    [
      "college.update",
      "department.manage",
      "college.membership.read",
      "college.role.assign",
      "college.audit.read",
      "social.moderate",
    ] as const
  ).some((permission) =>
    hasGrantedPermission({
      membershipStatus: tenant.membershipStatus,
      collegeStatus: tenant.collegeStatus,
      grants: tenant.grants,
      permission,
    })
  );

  const canAccessFaculty = (
    ["opportunity.create", "announcement.create", "event.approve"] as const
  ).some((permission) =>
    hasGrantedPermission({
      membershipStatus: tenant.membershipStatus,
      collegeStatus: tenant.collegeStatus,
      grants: tenant.grants,
      permission,
    })
  );

  const canPost = hasGrantedPermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "social.post.create",
  });

  const [feedPage, clubsPage] = await Promise.all([
    listFeed({ supabase, tenant, limit: 20, cursor: null }),
    listClubs({ supabase, tenant, status: "approved", limit: 50, cursor: null }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={tenant.collegeName}
        description={`Campus feed & community (${tenant.collegeSlug})`}
        badge={<Badge tone="success">Verified Tenant</Badge>}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canAccessFaculty ? (
              <Link href="/faculty" className={buttonVariants({ variant: "outline", size: "sm" })}>
                Faculty Studio
              </Link>
            ) : null}
            {canAccessAdmin ? (
              <Link href="/admin" className={buttonVariants({ variant: "outline", size: "sm" })}>
                College Admin
              </Link>
            ) : null}
            <SignOutButton />
          </div>
        }
      />

      <CampusFeed
        initialPosts={feedPage.items}
        initialNextCursor={feedPage.nextCursor}
        myClubs={clubsPage.items}
        canPost={canPost}
      />
    </div>
  );
}
