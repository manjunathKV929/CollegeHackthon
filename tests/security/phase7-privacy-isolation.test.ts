import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

import type { TenantContext } from "@/modules/authorization/service";
import {
  cancelAccountDeletion,
  exportOwnCampusData,
  getActiveDeletionRequest,
  requestAccountDeletion,
} from "@/modules/privacy/service";

const COLLEGE_A_ID = "11111111-1111-4111-8111-111111111111";
const USER_A_ID = "11111111-aaaa-4111-8111-111111111111";

const studentTenantA: TenantContext = {
  userId: USER_A_ID,
  email: "student.a@alpha.edu.test",
  collegeId: COLLEGE_A_ID,
  collegeSlug: "alpha-tech-demo",
  collegeName: "Alpha Tech",
  collegeStatus: "verified",
  membershipId: "mem-student-a",
  membershipType: "student",
  membershipStatus: "active",
  grants: [
    {
      roleName: "student",
      scopeType: "college",
      scopeId: null,
      permissions: ["post.read"],
      revokedAt: null,
    },
  ],
};

describe("Phase 7 privacy workflows tenant and user isolation", () => {
  it("scopes data export queries strictly to active tenant collegeId and userId", async () => {
    const tableFilters = new Map<string, Array<[string, unknown]>>();
    const insertedRows: Array<{ table: string; payload: unknown }> = [];

    const makeChain = (table: string) => {
      const filters: Array<[string, unknown]> = [];
      tableFilters.set(table, filters);

      const result =
        table === "profiles" || table === "college_memberships"
          ? { data: { id: `${table}-row` }, error: null }
          : { data: [], error: null };

      const builder = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          filters.push([col, val]);
          return builder;
        },
        order: () => builder,
        limit: () => Promise.resolve(result),
        maybeSingle: () => Promise.resolve(result),
        then: (resolve: (value: unknown) => void) => resolve(result),
      };

      return {
        select: () => builder,
        insert: (payload: unknown) => {
          insertedRows.push({ table, payload });
          return Promise.resolve({ error: null });
        },
      };
    };

    const fakeSupabase = {
      from: (table: string) => makeChain(table),
    } as unknown as SupabaseClient;

    const exported = await exportOwnCampusData({
      supabase: fakeSupabase,
      tenant: studentTenantA,
      requestId: "req-export-1",
    });

    expect(exported.college.id).toBe(COLLEGE_A_ID);
    expect(tableFilters.get("profiles")).toEqual([["id", USER_A_ID]]);
    for (const tenantTable of [
      "college_memberships",
      "club_memberships",
      "event_registrations",
      "notification_preferences",
    ]) {
      expect(tableFilters.get(tenantTable)).toEqual([
        ["college_id", COLLEGE_A_ID],
        ["user_id", USER_A_ID],
      ]);
    }
    expect(tableFilters.get("posts")).toEqual([
      ["college_id", COLLEGE_A_ID],
      ["author_id", USER_A_ID],
    ]);

    expect(insertedRows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          table: "data_export_requests",
          payload: expect.objectContaining({
            college_id: COLLEGE_A_ID,
            user_id: USER_A_ID,
            status: "completed",
          }),
        }),
        expect.objectContaining({
          table: "audit_logs",
          payload: expect.objectContaining({
            college_id: COLLEGE_A_ID,
            actor_id: USER_A_ID,
            action: "privacy.data_exported",
          }),
        }),
      ])
    );
  });

  it("forces server-side tenant/user scoping on deletion requests and maps duplicate pending conflict to 409", async () => {
    const insertedAudit: Array<unknown> = [];
    let simulateDuplicate = false;

    const fakeSupabase = {
      from: (table: string) => {
        if (table === "audit_logs") {
          return {
            insert: (payload: unknown) => {
              insertedAudit.push(payload);
              return Promise.resolve({ error: null });
            },
          };
        }
        return {
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                expect(payload.college_id).toBe(COLLEGE_A_ID);
                expect(payload.user_id).toBe(USER_A_ID);
                expect(payload.status).toBe("pending_review");
                if (simulateDuplicate) {
                  return { data: null, error: { code: "23505", message: "duplicate" } };
                }
                return {
                  data: {
                    id: "del-1",
                    status: "pending_review",
                    reason: payload.reason,
                    requested_at: "2026-12-13T10:00:00Z",
                    completed_at: null,
                  },
                  error: null,
                };
              },
            }),
          }),
        };
      },
    } as unknown as SupabaseClient;

    const created = await requestAccountDeletion({
      supabase: fakeSupabase,
      tenant: studentTenantA,
      reason: "Graduating",
      requestId: "req-del-1",
    });

    expect(created.id).toBe("del-1");
    expect(created.status).toBe("pending_review");
    expect(insertedAudit).toHaveLength(1);

    simulateDuplicate = true;
    await expect(
      requestAccountDeletion({
        supabase: fakeSupabase,
        tenant: studentTenantA,
        reason: "Duplicate attempt",
        requestId: "req-del-2",
      })
    ).rejects.toMatchObject({ status: 409, code: "CONFLICT" });
  });

  it("scopes deletion lookup and cancellation strictly to active tenant and user", async () => {
    const updateFilters: Array<[string, unknown]> = [];
    let foundPending = true;

    const fakeSupabase = {
      from: (table: string) => {
        if (table === "audit_logs") {
          return { insert: async () => ({ error: null }) };
        }
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: (_col: string, statuses: string[]) => ({
                  maybeSingle: async () => {
                    expect(statuses).toEqual(["pending_review", "approved"]);
                    return { data: null, error: null };
                  },
                }),
              }),
            }),
          }),
          update: (payload: Record<string, unknown>) => {
            expect(payload).toEqual({ status: "cancelled" });
            const chain = {
              eq: (col: string, val: unknown) => {
                updateFilters.push([col, val]);
                return chain;
              },
              select: () => ({
                maybeSingle: async () =>
                  foundPending
                    ? { data: { id: "del-1" }, error: null }
                    : { data: null, error: null },
              }),
            };
            return chain;
          },
        };
      },
    } as unknown as SupabaseClient;

    const active = await getActiveDeletionRequest({
      supabase: fakeSupabase,
      tenant: studentTenantA,
    });
    expect(active).toBeNull();

    const cancelled = await cancelAccountDeletion({
      supabase: fakeSupabase,
      tenant: studentTenantA,
      requestId: "req-cancel-1",
    });
    expect(cancelled).toEqual({ cancelled: true });
    expect(updateFilters).toEqual([
      ["college_id", COLLEGE_A_ID],
      ["user_id", USER_A_ID],
      ["status", "pending_review"],
    ]);

    foundPending = false;
    await expect(
      cancelAccountDeletion({
        supabase: fakeSupabase,
        tenant: studentTenantA,
        requestId: "req-cancel-2",
      })
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });
});
