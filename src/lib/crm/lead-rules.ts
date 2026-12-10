/**
 * Pure rules for leads (CRM phase 2, decision 2026-12-10). No database here.
 */

import type { LeadSource, LeadStage } from "@/models/crm/Sales";

export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  new: "New",
  contacted: "Contacted",
  site_visit: "Site visit",
  negotiating: "Negotiating",
  held: "Unit held",
  booked: "Booked",
  won: "Won",
  lost: "Lost",
};

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  marketplace: "Marketplace",
  project_link: "Project link",
  broker_link: "Broker link",
  office_qr: "Office QR code",
  walk_in: "Walk-in",
  import: "Imported",
  phone: "Phone call",
  referral: "Referral",
  other: "Other",
};

/** Stages a person may set by hand (booked and won follow the booking itself). */
export const MANUAL_STAGES: LeadStage[] = [
  "new",
  "contacted",
  "site_visit",
  "negotiating",
  "held",
  "lost",
];

export type LeadScore = "hot" | "warm" | "cold";
export const LEAD_SCORE_LABELS: Record<LeadScore, string> = {
  hot: "Hot",
  warm: "Warm",
  cold: "Cold",
};

const DAY_MS = 86_400_000;

/**
 * Automatic score from facts (decision: automatic, the agent may override):
 * site visit attended 2, deposit ready 2, budget confirmed 1, contact in the
 * last 7 days 1. Hot from 4 points, Warm from 2, else Cold.
 */
export function automaticScore(
  lead: {
    facts?: { siteVisitAttended?: boolean; budgetConfirmed?: boolean; depositReady?: boolean };
    lastContactAt?: Date | string | null;
  },
  now: Date,
): LeadScore {
  let points = 0;
  if (lead.facts?.siteVisitAttended) points += 2;
  if (lead.facts?.depositReady) points += 2;
  if (lead.facts?.budgetConfirmed) points += 1;
  if (lead.lastContactAt && now.getTime() - new Date(lead.lastContactAt).getTime() <= 7 * DAY_MS) {
    points += 1;
  }
  if (points >= 4) return "hot";
  if (points >= 2) return "warm";
  return "cold";
}

export function leadScore(
  lead: Parameters<typeof automaticScore>[0] & { scoreOverride?: string | null },
  now: Date,
): { score: LeadScore; automatic: LeadScore; overridden: boolean } {
  const automatic = automaticScore(lead, now);
  const own = lead.scoreOverride;
  if (own === "hot" || own === "warm" || own === "cold") {
    return { score: own, automatic, overridden: own !== automatic };
  }
  return { score: automatic, automatic, overridden: false };
}

/** Round-robin: the next agent after the last one (ids in a fixed order). */
export function nextInTurn(agentIds: string[], lastId: string): string {
  if (agentIds.length === 0) return "";
  const sorted = [...agentIds].sort();
  const at = sorted.indexOf(lastId);
  return sorted[(at + 1) % sorted.length];
}

/** A new lead nobody has contacted within the alert hours. */
export function needsAlert(
  lead: { stage: string; lastContactAt?: Date | null; alertedAt?: Date | null; createdAt?: Date },
  alertHours: number,
  now: Date,
): boolean {
  if (lead.stage !== "new" || lead.lastContactAt || lead.alertedAt || !lead.createdAt) return false;
  return now.getTime() - new Date(lead.createdAt).getTime() >= alertHours * 3_600_000;
}

// ------------------------------------------------------------------ import from Excel

export interface ImportedLead {
  name: string;
  phone: string;
  email: string;
  unitType: string;
  budget: number;
  notes: string;
}

const HEADERS: Record<string, keyof ImportedLead> = {
  name: "name",
  "full name": "name",
  client: "name",
  phone: "phone",
  mobile: "phone",
  "phone number": "phone",
  telephone: "phone",
  email: "email",
  "email address": "email",
  "unit type": "unitType",
  type: "unitType",
  interest: "unitType",
  budget: "budget",
  notes: "notes",
  note: "notes",
  comments: "notes",
};

/** Maps a sheet's rows (first row = headers) to leads; rows without a name or phone are skipped. */
export function readLeadSheet(rows: unknown[][]): { leads: ImportedLead[]; skipped: number } {
  const [head, ...body] = rows;
  if (!head) return { leads: [], skipped: 0 };
  const columns = head.map(
    (cell) =>
      HEADERS[
        String(cell ?? "")
          .trim()
          .toLowerCase()
      ],
  );
  const leads: ImportedLead[] = [];
  let skipped = 0;
  for (const row of body) {
    if (!row || row.every((cell) => String(cell ?? "").trim() === "")) continue;
    const lead: ImportedLead = {
      name: "",
      phone: "",
      email: "",
      unitType: "",
      budget: 0,
      notes: "",
    };
    columns.forEach((key, i) => {
      if (!key) return;
      const value = String(row[i] ?? "").trim();
      if (key === "budget") lead.budget = Number(value.replace(/[^\d.]/g, "")) || 0;
      else lead[key] = value.slice(0, key === "notes" ? 2000 : 150);
    });
    if (!lead.name || !lead.phone) skipped += 1;
    else leads.push(lead);
  }
  return { leads, skipped };
}
