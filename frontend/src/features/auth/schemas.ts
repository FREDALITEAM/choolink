import { z } from "@/lib/zod";
import { parseGhanaPhone, phoneProblemMessage } from "@/lib/format/phone";
import { passwordProblem, type PasswordLevel } from "./password";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const phoneField = z
  .string()
  .trim()
  .min(1, "Enter your phone number")
  .superRefine((value, ctx) => {
    const parsed = parseGhanaPhone(value);
    if (!parsed.ok) ctx.addIssue({ code: "custom", message: phoneProblemMessage(parsed.problem) });
  });

const passwordField = (level: PasswordLevel) =>
  z
    .string()
    .min(1, "Enter a password")
    .superRefine((value, ctx) => {
      const problem = passwordProblem(value, level);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    });

const name = (label: string) =>
  z.string().trim().min(1, `Enter your ${label}`).max(60, `${label} is too long`);

// mirrors parseIdentifier() and the password rule in auth.controller.ts (login)
export const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, "Enter your phone number or email")
    .refine(
      (value) =>
        value.includes("@") ? EMAIL.test(value) && value.length <= 254 : parseGhanaPhone(value).ok,
      "Enter a valid Ghana phone number or email address",
    ),
  password: z.string().min(1, "Enter your password").max(200, "Password is too long"),
});
export type LoginInput = z.infer<typeof loginSchema>;

// mirrors AuthController.register() (customers use the standard password rule)
export const registerSchema = z.object({
  firstName: name("first name"),
  lastName: name("last name"),
  phone: phoneField,
  password: passwordField("standard"),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const phoneSchema = z.object({ phone: phoneField });
export type PhoneInput = z.infer<typeof phoneSchema>;

// mirrors AuthController.resetPassword()
export const resetSchema = z.object({
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
  newPassword: passwordField("standard"),
});
export type ResetInput = z.infer<typeof resetSchema>;

// mirrors AuthController.activate() (administrators use the strong password rule)
export const activateSchema = z
  .object({
    password: passwordField("strong"),
    confirm: z.string().min(1, "Type the password again"),
  })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    message: "The passwords do not match",
  });
export type ActivateInput = z.infer<typeof activateSchema>;
