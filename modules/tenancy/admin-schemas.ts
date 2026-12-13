import { z } from "zod";

export const updateCollegeSettingsSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    officialWebsite: z
      .string()
      .trim()
      .url()
      .refine((v) => v.startsWith("https://"), "Official website must use https://")
      .nullable()
      .optional(),
    address: z.string().trim().min(4).max(300).nullable().optional(),
    timezone: z.string().trim().min(2).max(64).optional(),
    signupPolicy: z.enum(["invitation_only", "verified_domain", "both"]).optional(),
  })
  .strict();

export const adminMemberStatusSchema = z
  .object({
    decision: z.enum(["approve", "reject", "suspend", "reactivate", "revoke"]),
    departmentId: z.string().uuid().nullable().optional(),
    assignedRole: z.enum(["student", "faculty", "college_admin"]).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const roleAssignmentMutationSchema = z
  .object({
    action: z.enum(["grant", "revoke"]),
    userId: z.string().uuid(),
    roleName: z.enum(["college_admin", "department_head", "faculty", "student"]),
    scopeType: z.enum(["college", "department"]).default("college"),
    scopeId: z.string().uuid().nullable().optional(),
  })
  .strict()
  .refine((data) => data.scopeType !== "department" || Boolean(data.scopeId), {
    message: "Department scope requires a department scopeId.",
    path: ["scopeId"],
  });
