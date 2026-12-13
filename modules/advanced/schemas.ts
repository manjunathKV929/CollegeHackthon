import { z } from "zod";

export const DEFAULT_TENANT_FEATURE_FLAGS = {
  certificates_enabled: false,
  transcript_enabled: false,
  calendar_export_enabled: true,
  team_finder_enabled: false,
} as const;

export type TenantFeatureFlags = {
  certificates_enabled: boolean;
  transcript_enabled: boolean;
  calendar_export_enabled: boolean;
  team_finder_enabled: boolean;
};

export type TenantFeatureKey = keyof TenantFeatureFlags;

export const tenantFeatureFlagsSchema = z
  .object({
    certificates_enabled: z.boolean().optional(),
    transcript_enabled: z.boolean().optional(),
    calendar_export_enabled: z.boolean().optional(),
    team_finder_enabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.certificates_enabled !== undefined ||
      data.transcript_enabled !== undefined ||
      data.calendar_export_enabled !== undefined ||
      data.team_finder_enabled !== undefined,
    { message: "At least one feature flag must be provided." }
  );

export const issueEventCertificatesSchema = z
  .object({
    registrationIds: z.array(z.string().uuid()).min(1).max(200).optional(),
    title: z.string().trim().min(2).max(160).optional(),
  })
  .strict();

export const createTeamPostSchema = z
  .object({
    eventId: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().min(5).max(1000),
    neededRoles: z.array(z.string().trim().min(2).max(40)).max(8).default([]),
    maxTeamSize: z.number().int().min(2).max(10).default(4),
  })
  .strict();

export const updateTeamPostSchema = z
  .object({
    status: z.enum(["open", "closed"]),
  })
  .strict();

export const createTeamJoinRequestSchema = z
  .object({
    message: z.string().trim().max(500).default(""),
  })
  .strict();

export const decideTeamJoinRequestSchema = z
  .object({
    decision: z.enum(["accepted", "rejected"]),
  })
  .strict();
