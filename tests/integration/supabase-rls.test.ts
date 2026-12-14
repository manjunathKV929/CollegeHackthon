import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";

/**
 * Live PostgreSQL / Supabase RLS Two-Tenant Isolation Test Suite.
 *
 * Requires a running local Supabase instance (`npx supabase start` + migrations applied)
 * and environment variables:
 *   NEXT_PUBLIC_SUPABASE_URL
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY
 *   SUPABASE_SERVICE_ROLE_KEY
 *
 * Execute with: npm run test:rls
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !anonKey || !serviceRoleKey || url.includes("your-project-ref")) {
  throw new Error(
    "Live RLS test suite requires NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY."
  );
}

const COLLEGE_A_ID = "11111111-1111-4111-8111-111111111111";
const COLLEGE_B_ID = "22222222-2222-4222-8222-222222222222";

describe("Live PostgreSQL RLS two-tenant isolation (College A vs College B)", () => {
  it("isolates College A and College B records, profiles, memberships, and composite FKs", async () => {
    const admin = createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const suffix = crypto.randomUUID().slice(0, 8);
    const emailA = `student.a.${suffix}@alpha.edu.test`;
    const emailB = `student.b.${suffix}@beta.edu.test`;
    const password = "TestPassword!2026";

    const { data: userA, error: errA } = await admin.auth.admin.createUser({
      email: emailA,
      password,
      email_confirm: true,
    });
    expect(errA).toBeNull();
    expect(userA.user).toBeTruthy();

    const { data: userB, error: errB } = await admin.auth.admin.createUser({
      email: emailB,
      password,
      email_confirm: true,
    });
    expect(errB).toBeNull();
    expect(userB.user).toBeTruthy();

    const userAId = userA.user!.id;
    const userBId = userB.user!.id;

    try {
      await admin.from("college_memberships").insert([
        {
          college_id: COLLEGE_A_ID,
          user_id: userAId,
          membership_type: "student",
          status: "active",
        },
        {
          college_id: COLLEGE_B_ID,
          user_id: userBId,
          membership_type: "student",
          status: "active",
        },
      ]);

      // Sign in as Student A via anon client (subject to RLS)
      const clientA = createClient(url, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { error: signInErr } = await clientA.auth.signInWithPassword({
        email: emailA,
        password,
      });
      expect(signInErr).toBeNull();

      // 1. Student A cannot read College B
      const { data: collegeBRead } = await clientA
        .from("colleges")
        .select("id")
        .eq("id", COLLEGE_B_ID);
      expect(collegeBRead).toEqual([]);

      // 2. Student A cannot read Student B's profile
      const { data: profileBRead } = await clientA.from("profiles").select("id").eq("id", userBId);
      expect(profileBRead).toEqual([]);

      // 3. Student A cannot read College B memberships
      const { data: membershipBRead } = await clientA
        .from("college_memberships")
        .select("id")
        .eq("college_id", COLLEGE_B_ID);
      expect(membershipBRead).toEqual([]);

      // 4. Student A cannot insert a membership for themselves into College B with status = 'active'
      const { error: forgedInsertErr } = await clientA.from("college_memberships").insert({
        college_id: COLLEGE_B_ID,
        user_id: userAId,
        membership_type: "student",
        status: "active",
      });
      expect(forgedInsertErr).not.toBeNull();

      // 5. Composite FK rejects assigning College B user to a College A role assignment
      const { data: studentRole } = await admin
        .from("roles")
        .select("id")
        .is("college_id", null)
        .eq("name", "student")
        .single();

      const { error: crossTenantFkErr } = await admin.from("user_role_assignments").insert({
        college_id: COLLEGE_A_ID,
        user_id: userBId,
        role_id: studentRole!.id,
        scope_type: "college",
      });
      expect(crossTenantFkErr).not.toBeNull();

      // 6. Phase 2: Student A cannot read College B departments or insert into College B departments
      const { data: deptBRead } = await clientA
        .from("departments")
        .select("id")
        .eq("college_id", COLLEGE_B_ID);
      expect(deptBRead).toEqual([]);

      const { error: deptBWriteErr } = await clientA.from("departments").insert({
        college_id: COLLEGE_B_ID,
        name: "Rogue Dept",
        slug: "rogue-dept",
      });
      expect(deptBWriteErr).not.toBeNull();

      // 7. Phase 2: Composite FK rejects assigning College B user as head of College A department
      const { error: crossTenantHeadErr } = await admin.from("departments").insert({
        college_id: COLLEGE_A_ID,
        name: "Cross Tenant Head Test",
        slug: `cross-head-${suffix}`,
        head_user_id: userBId,
      });
      expect(crossTenantHeadErr).not.toBeNull();

      // 8. Phase 3: Draft club in College A is hidden from other College A students, and College B clubs are isolated
      const { data: clubB, error: clubBErr } = await admin
        .from("clubs")
        .insert({
          college_id: COLLEGE_B_ID,
          name: `Beta Robotics ${suffix}`,
          slug: `beta-robotics-${suffix}`,
          status: "approved",
          created_by: userBId,
        })
        .select("id")
        .single();
      expect(clubBErr).toBeNull();

      const { data: readClubB } = await clientA.from("clubs").select("id").eq("id", clubB!.id);
      expect(readClubB).toEqual([]);

      // Composite FK prevents College A user from joining a College B club under College A
      const { error: crossClubMemErr } = await admin.from("club_memberships").insert({
        college_id: COLLEGE_A_ID,
        club_id: clubB!.id,
        user_id: userAId,
        status: "active",
      });
      expect(crossClubMemErr).not.toBeNull();

      // 9. Phase 4: Atomic event capacity race (capacity = 1) & QR anti-replay
      const emailA2 = `student.a2.${suffix}@alpha.edu.test`;
      const { data: userA2 } = await admin.auth.admin.createUser({
        email: emailA2,
        password,
        email_confirm: true,
      });
      const userA2Id = userA2.user!.id;

      try {
        await admin.from("college_memberships").insert({
          college_id: COLLEGE_A_ID,
          user_id: userA2Id,
          membership_type: "student",
          status: "active",
        });
        await admin.from("user_role_assignments").insert([
          {
            college_id: COLLEGE_A_ID,
            user_id: userAId,
            role_id: studentRole!.id,
            scope_type: "college",
          },
          {
            college_id: COLLEGE_A_ID,
            user_id: userA2Id,
            role_id: studentRole!.id,
            scope_type: "college",
          },
        ]);

        const { data: eventA } = await admin
          .from("events")
          .insert({
            college_id: COLLEGE_A_ID,
            created_by: userAId,
            title: `Race Test ${suffix}`,
            starts_at: new Date(Date.now() + 3_600_000).toISOString(),
            ends_at: new Date(Date.now() + 7_200_000).toISOString(),
            capacity: 1,
            status: "published",
            approval_state: "approved",
          })
          .select("id")
          .single();

        const clientA2 = createClient(url, anonKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        await clientA2.auth.signInWithPassword({ email: emailA2, password });

        const [r1, r2] = await Promise.all([
          clientA.rpc("register_for_event", {
            target_college_id: COLLEGE_A_ID,
            target_event_id: eventA!.id,
            target_code_hash: `hash1_${suffix}`,
          }),
          clientA2.rpc("register_for_event", {
            target_college_id: COLLEGE_A_ID,
            target_event_id: eventA!.id,
            target_code_hash: `hash2_${suffix}`,
          }),
        ]);

        const outcomes = [
          (r1.data as { outcome: string }).outcome,
          (r2.data as { outcome: string }).outcome,
        ].sort();
        expect(outcomes).toEqual(["registered", "waitlisted"]);

        // Duplicate registration is idempotent
        const dupRes = await clientA.rpc("register_for_event", {
          target_college_id: COLLEGE_A_ID,
          target_event_id: eventA!.id,
          target_code_hash: `hash_dup_${suffix}`,
        });
        expect(["already_registered", "already_waitlisted"]).toContain(
          (dupRes.data as { outcome: string }).outcome
        );

        // 10. Phase 5: Campus posts, followers_only visibility, blocks, and cross-tenant isolation
        const { data: postA } = await clientA
          .from("posts")
          .insert({
            college_id: COLLEGE_A_ID,
            author_id: userAId,
            post_type: "update",
            body: `Followers only post ${suffix}`,
            visibility: "followers_only",
            status: "published",
          })
          .select("id")
          .single();

        // Student B (College B) cannot read College A post
        const { data: readPostByB } = await clientA2.from("posts").select("id").eq("id", postA!.id);
        // Student A2 (not yet following Student A) cannot see followers_only post
        expect(readPostByB).toEqual([]);

        // Student B (College B) cannot read College A posts
        const clientB = createClient(url, anonKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        await clientB.auth.signInWithPassword({ email: emailB, password });
        const { data: crossTenantPostRead } = await clientB
          .from("posts")
          .select("id")
          .eq("college_id", COLLEGE_A_ID);
        expect(crossTenantPostRead).toEqual([]);

        // 11. Phase 6: Audience-scoped announcements & external opportunity tenant isolation
        const { data: facultyOnlyAnn } = await admin
          .from("announcements")
          .insert({
            college_id: COLLEGE_A_ID,
            created_by: userAId,
            title: `Faculty Notice ${suffix}`,
            body: "Faculty only",
            audience_scope: "faculty_only",
            status: "published",
            published_at: new Date().toISOString(),
          })
          .select("id")
          .single();

        const { data: studentReadFacultyAnn } = await clientA2
          .from("announcements")
          .select("id")
          .eq("id", facultyOnlyAnn!.id);
        expect(studentReadFacultyAnn).toEqual([]);

        const { data: oppA } = await admin
          .from("opportunities")
          .insert({
            college_id: COLLEGE_A_ID,
            created_by: userAId,
            title: `External Hackathon ${suffix}`,
            opportunity_type: "hackathon",
            organizer: "External Org",
            source_url: "https://example.org/hack",
            verification_state: "verified",
            status: "published",
          })
          .select("id")
          .single();

        // External opportunity in College A does NOT grant College B access
        const { data: oppReadByB } = await clientB
          .from("opportunities")
          .select("id")
          .eq("id", oppA!.id);
        expect(oppReadByB).toEqual([]);

        // 12. Phase 7: Privacy data_export_requests and deletion_requests isolation
        const { data: exportRowA } = await admin
          .from("data_export_requests")
          .insert({
            college_id: COLLEGE_A_ID,
            user_id: userAId,
            status: "completed",
            completed_at: new Date().toISOString(),
          })
          .select("id")
          .single();

        const { data: exportReadByA2 } = await clientA2
          .from("data_export_requests")
          .select("id")
          .eq("id", exportRowA!.id);
        expect(exportReadByA2).toEqual([]);

        const { data: exportReadByB } = await clientB
          .from("data_export_requests")
          .select("id")
          .eq("id", exportRowA!.id);
        expect(exportReadByB).toEqual([]);

        const { data: deletionRowA } = await admin
          .from("deletion_requests")
          .insert({
            college_id: COLLEGE_A_ID,
            user_id: userAId,
            reason: "Graduating",
            status: "pending_review",
          })
          .select("id")
          .single();

        const { data: deletionReadByA2 } = await clientA2
          .from("deletion_requests")
          .select("id")
          .eq("id", deletionRowA!.id);
        expect(deletionReadByA2).toEqual([]);

        const { data: deletionReadByB } = await clientB
          .from("deletion_requests")
          .select("id")
          .eq("id", deletionRowA!.id);
        expect(deletionReadByB).toEqual([]);

        // 13. Phase 8: Team Finder & Event Certificates cross-tenant RLS isolation
        const { data: teamPostA } = await admin
          .from("team_posts")
          .insert({
            college_id: COLLEGE_A_ID,
            event_id: eventA!.id,
            creator_id: userAId,
            title: `Hackathon Team ${suffix}`,
            description: "Looking for React & Supabase teammates",
            needed_roles: ["Frontend", "Backend"],
            max_team_size: 4,
            status: "open",
          })
          .select("id")
          .single();

        const { data: teamReadByA2 } = await clientA2
          .from("team_posts")
          .select("id")
          .eq("id", teamPostA!.id);
        expect(teamReadByA2).toHaveLength(1);

        const { data: teamReadByB } = await clientB
          .from("team_posts")
          .select("id")
          .eq("id", teamPostA!.id);
        expect(teamReadByB).toEqual([]);

        const { error: joinByBError } = await clientB.from("team_join_requests").insert({
          college_id: COLLEGE_A_ID,
          team_post_id: teamPostA!.id,
          applicant_id: userBId,
          message: "Cross-tenant attempt",
        });
        expect(joinByBError).not.toBeNull();

        const { data: certsReadByB } = await clientB
          .from("event_certificates")
          .select("id")
          .eq("college_id", COLLEGE_A_ID);
        expect(certsReadByB).toEqual([]);

        // 14. Remediation Phase 2: Locked audit_logs, cross-tenant RPCs, follows self-accept & club self-activation
        const { error: forgedAuditError } = await clientA.from("audit_logs").insert({
          college_id: COLLEGE_A_ID,
          actor_id: userAId,
          action: "forged.admin.event",
          target_type: "user",
          target_id: userAId,
          request_id: "forged",
        });
        expect(forgedAuditError).not.toBeNull();

        const { error: crossTenantExpireError } = await clientA.rpc("expire_due_opportunities", {
          target_college_id: null,
        });
        expect(crossTenantExpireError).not.toBeNull();

        await admin.from("follows").insert({
          college_id: COLLEGE_A_ID,
          follower_id: userAId,
          followed_id: userA2Id,
          status: "pending",
        });
        const { data: selfAcceptedFollow } = await clientA
          .from("follows")
          .update({ status: "accepted" })
          .eq("college_id", COLLEGE_A_ID)
          .eq("follower_id", userAId)
          .eq("followed_id", userA2Id)
          .select("id");
        expect(selfAcceptedFollow).toEqual([]);

        const { data: clubA } = await admin
          .from("clubs")
          .insert({
            college_id: COLLEGE_A_ID,
            name: `Locked Club ${suffix}`,
            slug: `locked-club-${suffix}`,
            created_by: userA2Id,
            status: "approved",
            membership_policy: "approval_required",
          })
          .select("id")
          .single();
        await admin.from("club_memberships").insert({
          college_id: COLLEGE_A_ID,
          club_id: clubA!.id,
          user_id: userAId,
          status: "pending",
        });
        const { data: selfActivatedClub } = await clientA
          .from("club_memberships")
          .update({ status: "active" })
          .eq("college_id", COLLEGE_A_ID)
          .eq("club_id", clubA!.id)
          .eq("user_id", userAId)
          .select("id");
        expect(selfActivatedClub).toEqual([]);
      } finally {
        await admin.auth.admin.deleteUser(userA2Id);
      }
    } finally {
      await admin.auth.admin.deleteUser(userAId);
      await admin.auth.admin.deleteUser(userBId);
    }
  });
});
