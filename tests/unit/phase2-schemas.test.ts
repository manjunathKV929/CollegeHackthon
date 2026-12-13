import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/http/errors";
import { decodeCursor, encodeCursor, parsePageLimit } from "@/lib/http/pagination";
import {
  createAcademicTermSchema,
  createDepartmentSchema,
  updateDepartmentSchema,
} from "@/modules/departments/schemas";
import {
  roleAssignmentMutationSchema,
  updateCollegeSettingsSchema,
} from "@/modules/tenancy/admin-schemas";

describe("Phase 2 pagination & strict Zod schemas", () => {
  it("encodes and decodes valid cursors and rejects tampered cursors", () => {
    const cursor = encodeCursor({
      createdAt: "2026-12-12T10:00:00Z",
      id: "11111111-1111-4111-8111-111111111111",
    });

    expect(decodeCursor(cursor)).toEqual({
      createdAt: "2026-12-12T10:00:00Z",
      id: "11111111-1111-4111-8111-111111111111",
    });

    expect(() => decodeCursor("not-valid-base64-json")).toThrowError(ApiError);
    expect(parsePageLimit("25")).toBe(25);
    expect(() => parsePageLimit("999")).toThrowError(ApiError);
  });

  it("rejects client-supplied college_id or status on college settings and department creation", () => {
    expect(
      updateCollegeSettingsSchema.safeParse({
        name: "Alpha Tech",
        status: "suspended",
      }).success
    ).toBe(false);

    expect(
      createDepartmentSchema.safeParse({
        name: "CSE",
        slug: "cse",
        college_id: "22222222-2222-4222-8222-222222222222",
      }).success
    ).toBe(false);

    expect(
      updateDepartmentSchema.safeParse({
        name: "CSE Updated",
        collegeId: "22222222-2222-4222-8222-222222222222",
      }).success
    ).toBe(false);
  });

  it("validates academic term date order and department-scoped role rules", () => {
    expect(
      createAcademicTermSchema.safeParse({
        name: "Spring 2027",
        startsOn: "2027-05-01",
        endsOn: "2027-01-01",
      }).success
    ).toBe(false);

    expect(
      roleAssignmentMutationSchema.safeParse({
        action: "grant",
        userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        roleName: "department_head",
        scopeType: "department",
        scopeId: null,
      }).success
    ).toBe(false);
  });
});
