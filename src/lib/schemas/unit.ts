import { z } from "zod";
import {
  KITCHEN_TYPES,
  MAX_ENSUITES,
  MAX_UNIT_PHOTOS,
  UNIT_FEATURES,
  UNIT_LAYOUTS,
} from "@/lib/building";
import { UNIT_PURPOSES, UNIT_STATUSES } from "@/lib/domain-enums";
import { isPropertyImageUrl, PROPERTY_IMAGE_ERROR } from "@/lib/upload-rules";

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
    // Bedrooms with a bathroom inside, counted in baths (client 2026-12-12).
    ensuites: z.coerce.number().int().min(0).max(MAX_ENSUITES).optional(),
    area: z.coerce.number().nonnegative().optional(),
    // Bedsitter … 4 bedroom (homes); null for shops, offices and store rooms.
    layout: z.enum(UNIT_LAYOUTS).nullable().optional(),
    name: z.string().trim().min(1).max(24).optional(),
    // Balcony, en-suite… and the home's own photos (client sketch review, 2026-12-11).
    features: z.array(z.enum(UNIT_FEATURES)).max(UNIT_FEATURES.length).optional(),
    kitchen: z.enum(KITCHEN_TYPES).nullable().optional(),
    photos: z
      .array(z.string().trim().refine(isPropertyImageUrl, PROPERTY_IMAGE_ERROR))
      .max(MAX_UNIT_PHOTOS, `Up to ${MAX_UNIT_PHOTOS} photos`)
      .optional(),
  })
  .strict();

export type UnitUpdateInput = z.infer<typeof unitUpdateInput>;
