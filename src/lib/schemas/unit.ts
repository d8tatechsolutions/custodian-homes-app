import { z } from "zod";
import { UNIT_LAYOUTS } from "@/lib/building";
import { UNIT_PURPOSES, UNIT_STATUSES } from "@/lib/domain-enums";

export const unitUpdateInput = z
  .object({
    status: z.enum(UNIT_STATUSES).optional(),
    // A unit is never "parking" (parking floors hold no units).
    purpose: z.enum(UNIT_PURPOSES).nullable().optional(),
    rent: z.coerce.number().nonnegative().nullable().optional(),
    serviceCharge: z.coerce.number().nonnegative().optional(),
    rentIncludesServiceCharge: z.boolean().optional(),
    rentSharePercent: z.coerce.number().int().min(0).max(100).optional(),
    serviceChargeSharePercent: z.coerce.number().int().min(0).max(100).optional(),
    beds: z.coerce.number().int().nonnegative().optional(),
    baths: z.coerce.number().int().nonnegative().optional(),
    area: z.coerce.number().nonnegative().optional(),
    // Bedsitter … 4 bedroom (homes); null for shops, offices and store rooms.
    layout: z.enum(UNIT_LAYOUTS).nullable().optional(),
    name: z.string().trim().min(1).max(24).optional(),
  })
  .strict();

export type UnitUpdateInput = z.infer<typeof unitUpdateInput>;
