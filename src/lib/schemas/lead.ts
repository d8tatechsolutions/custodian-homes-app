import { z } from "zod";
import { LEAD_STATUSES } from "@/lib/domain-enums";

export const leadInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  phone: z.string().trim().min(1, "Phone is required").max(30),
  email: z.string().trim().max(120).email("Invalid email").optional().or(z.literal("")),
  propertyId: z.string().trim().min(1).max(64).optional(),
  unitId: z.string().trim().min(1).max(64).optional(),
  status: z.enum(LEAD_STATUSES).optional(),
  source: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export type LeadInput = z.infer<typeof leadInput>;

export const leadUpdateInput = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  notes: z.string().max(2000).trim().optional(),
  source: z.string().trim().optional(),
});

export type LeadUpdateInput = z.infer<typeof leadUpdateInput>;

export const leadIdParam = z.object({
  id: z.string().trim().min(1, "Lead id is required"),
});
