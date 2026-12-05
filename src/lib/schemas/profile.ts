import { z } from "zod";

import { isValidE164 } from "@/lib/phone";

const optionalPhone = z
  .string()
  .trim()
  .refine((value) => value === "" || isValidE164(value), "Enter a valid number with country code")
  .optional();

export const profileUpdate = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120).optional(),
  phone: optionalPhone,
  whatsapp: optionalPhone,
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password is too long")
    .optional(),
});

export type ProfileUpdate = z.infer<typeof profileUpdate>;
