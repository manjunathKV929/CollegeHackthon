import { z } from "zod";

const optionalHttpsUrl = z
  .string()
  .trim()
  .url()
  .refine((value) => value.startsWith("https://"), {
    message: "URL must use https://",
  })
  .nullable()
  .optional();

export const signupSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(10, "Password must be at least 10 characters").max(128),
    displayName: z.string().trim().min(2).max(120),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(128),
  })
  .strict();

export const updateProfileSchema = z
  .object({
    displayName: z.string().trim().min(2).max(120).optional(),
    bio: z.string().trim().max(500).optional(),
    skills: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    interests: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    portfolioUrl: optionalHttpsUrl,
    linkedinUrl: optionalHttpsUrl,
    githubUrl: optionalHttpsUrl,
  })
  .strict();

export const acceptInvitationSchema = z
  .object({
    token: z.string().trim().min(16).max(256),
  })
  .strict();

export const resendVerificationSchema = z
  .object({
    email: z.string().trim().email().max(254),
  })
  .strict();

export const forgotPasswordSchema = z
  .object({
    email: z.string().trim().email().max(254),
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    password: z.string().min(10, "Password must be at least 10 characters").max(128),
  })
  .strict();
