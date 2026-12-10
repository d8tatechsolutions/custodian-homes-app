import { z } from "zod";
import type { ClientRow } from "@/lib/crm/clients";
import { LEAD_STAGES } from "@/models/crm/Sales";

/** The client form and the client as screens see it (shared by the client routes). */

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((v) => v === "" || z.string().email().safeParse(v).success, "Enter a valid email");
const person = z.object({
  name: z.string().trim().min(2).max(150),
  phone: z.string().trim().max(32).optional(),
  email: email.optional(),
  relation: z.string().trim().max(60).optional(),
});

export const clientFields = z.object({
  kind: z.enum(["person", "company"]).optional(),
  name: z.string().trim().min(2, "Enter the client's name").max(150),
  phone: z.string().trim().min(6, "Enter the mobile number").max(32),
  otherPhones: z.array(z.string().trim().max(32)).max(4).optional(),
  email: email.optional(),
  taxPin: z.string().trim().max(20).optional(),
  companyRegNo: z.string().trim().max(40).optional(),
  address: z.string().trim().max(300).optional(),
  country: z.string().trim().max(2).optional(),
  coBuyers: z.array(person).max(4).optional(),
  nextOfKin: person.nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  notes: z.string().trim().max(5000).optional(),
  marketingConsent: z.boolean().optional(),
});

export function clientView(row: ClientRow) {
  return {
    id: String(row._id),
    kind: row.kind,
    name: row.name,
    phones: row.phones,
    email: row.email ?? "",
    taxPin: row.taxPin ?? "",
    companyRegNo: row.companyRegNo ?? "",
    address: row.address ?? "",
    coBuyers: row.coBuyers ?? [],
    nextOfKin: row.nextOfKin ?? null,
    tags: row.tags ?? [],
    notes: row.notes ?? "",
    marketingConsent: Boolean(row.marketingConsent),
    hasAccount: Boolean(row.userId),
    ownerUserId: row.ownerUserId ?? "",
    brokerUserId: row.brokerUserId ?? "",
    creditUntil: row.creditUntil ? new Date(row.creditUntil).toISOString() : null,
    identity: row.identity?.status ?? "none",
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
  };
}

/** A bulk message and its audience (shared by the message and preview routes). */
export const bulkInput = z.object({
  channel: z.enum(["email", "sms"]),
  purpose: z.enum(["marketing", "service"]),
  subject: z.string().trim().max(200).optional(),
  body: z.string().trim().max(5000),
  audience: z.object({
    who: z.enum(["leads", "buyers"]),
    developmentId: z
      .string()
      .regex(/^[a-f0-9]{24}$/)
      .optional(),
    stages: z.array(z.enum(LEAD_STAGES)).max(10).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  }),
});
