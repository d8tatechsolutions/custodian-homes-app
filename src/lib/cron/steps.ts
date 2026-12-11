import { runAccountCleanup } from "@/lib/account-cleanup";
import { expireBids } from "@/lib/broker-bids";
import { runCommissionClawbacks } from "@/lib/commission-settlement";
import type { CronStep } from "@/lib/cron/daily";
import { runInstalmentReminders } from "@/lib/developments";
import { runQueuedInvoiceEmails } from "@/lib/document-emails";
import { isBrokerBidsEnabled, isTasksV2Enabled } from "@/lib/feature-flags";
import { refreshRates } from "@/lib/fx-rates";
import { runInvoiceReminders } from "@/lib/invoice-reminders";
import { runAutomaticInvoices } from "@/lib/invoice-run";
import { applyLateFees } from "@/lib/late-fees";
import { runLeaseRenewalReminders } from "@/lib/lease-renewals";
import { upgradeFingerprints } from "@/lib/listing-fingerprint";
import { runTaskReminders } from "@/lib/maintenance/notify";
import { runDueSchedules } from "@/lib/maintenance/schedules";
import { runWeeklyDigest } from "@/lib/marketing-digest";
import { remindUnpaidMoveIns } from "@/lib/move-in";
import { notifyOverdueInvoices } from "@/lib/notifications";
import { runOwnerReports } from "@/lib/owner-reports";
import { indexPublishedPhotos } from "@/lib/property-publish";
import { applyDueRentChanges } from "@/lib/rent-changes";
import { expireSaleRequests } from "@/lib/sale-requests";
import { allowSeveralTeamPlaces } from "@/lib/team-index";
import { runTenantRetention } from "@/lib/tenant-retention";
import { runVisitReminders } from "@/lib/visit-service";
import { BrokerListing } from "@/models/BrokerListing";
import { SaleListing } from "@/models/SaleListing";

/** Ordered list of daily steps. Later phases append their steps here. */
export function dailySteps(): CronStep[] {
  return [
    {
      // TEN-2: a rent change whose month has started becomes the lease rent.
      // First, so anything billed later in the run uses it.
      name: "rent-changes",
      run: async (now) => applyDueRentChanges(now),
    },
    {
      // TEN-3: leases ending in 60 days, and ones that ended without renewal.
      name: "lease-renewals",
      run: async (now) => runLeaseRenewalReminders(now),
    },
    {
      // INV-3: this month’s rent invoices, made and issued automatically.
      // After rent-changes, so a new rent is billed from its first month.
      name: "monthly-invoices",
      run: async (now) => runAutomaticInvoices(now),
    },
    {
      // INV-4: the late fee on rent invoices overdue past the property’s days.
      name: "late-fees",
      run: async (now) => applyLateFees(now),
    },
    {
      // INV-5: reminders before, on and after the due date; owners' daily summary.
      name: "invoice-reminders",
      run: async (now) => runInvoiceReminders(now),
    },
    {
      // INV-9: PDF invoices still waiting to be emailed.
      name: "invoice-emails",
      run: async () => runQueuedInvoiceEmails(15_000),
    },
    {
      // BRK-1: commission on a tenant who left within 3 months is taken back.
      name: "commission-clawbacks",
      run: async (now) => runCommissionClawbacks(now),
    },
    {
      // ACC-4: unconfirmed, empty accounts: a reminder at 7 days, removed at 30.
      name: "account-cleanup",
      run: async (now) => runAccountCleanup(now),
    },
    {
      // OPS-3: tenant records 7 years after the tenant left are anonymised.
      name: "tenant-retention",
      run: async (now) => runTenantRetention(now),
    },
    {
      // Rent overdue reminders for every tenant, not only when someone opens an
      // invoice list. Each invoice is notified once (dedupe key), so a daily run
      // is safe; the last 60 days keep the run small.
      name: "overdue-invoices",
      run: async (now) => {
        const ok = await notifyOverdueInvoices(now, {
          dueDate: { $gte: new Date(now.getTime() - 60 * 86_400_000), $lt: now },
        });
        if (!ok) throw new Error("Some overdue notices failed");
        return { swept: true };
      },
    },
    {
      // First week of the month: each managed owner's report for the last one.
      name: "owner-reports",
      run: async (now) => runOwnerReports(now),
    },
    {
      // Mondays: the new-listings email for people who opted in.
      name: "marketing-digest",
      run: async (now) => runWeeklyDigest(now),
    },
    {
      // Visits tomorrow: a reminder to the tenant and the host.
      name: "visit-reminders",
      run: async (now) => runVisitReminders(now),
    },
    {
      // Older deployments may bring back the one-team-per-person index; agents
      // on several teams need it gone (lib/team-index). Cheap and idempotent.
      name: "team-index",
      run: async () => ({ repaired: await allowSeveralTeamPlaces({ force: true }) }),
    },
    {
      name: "fx-refresh",
      run: async (now) => {
        // Every currency (lib/fx-rates); also keeps the USD/KES rows current.
        const quote = await refreshRates(now);
        if (!quote) throw new Error("Exchange-rate provider unavailable; last known rates kept");
        return { source: quote.source, publishedAt: quote.publishedAt, flagged: quote.flagged };
      },
    },
    {
      name: "recurring-tasks",
      run: async (now) => {
        if (!isTasksV2Enabled()) return { skipped: "TASKS_V2_ENABLED is off" };
        return runDueSchedules(now);
      },
    },
    {
      // After recurring-tasks, so copies created today are included.
      name: "task-reminders",
      run: async (now) => {
        if (!isTasksV2Enabled()) return { skipped: "TASKS_V2_ENABLED is off" };
        return runTaskReminders(now);
      },
    },
    {
      name: "broker-bid-expiry",
      run: async (now) => {
        if (!isBrokerBidsEnabled()) return { skipped: "BROKER_BIDS_ENABLED is off" };
        return expireBids(now);
      },
    },
    {
      name: "broker-listing-expiry",
      run: async (now) => {
        if (!isBrokerBidsEnabled()) return { skipped: "BROKER_BIDS_ENABLED is off" };
        const res = await BrokerListing.updateMany(
          { status: "approved", expiresAt: { $lte: now } },
          { $set: { status: "expired" } },
        );
        return { expired: res.modifiedCount ?? 0 };
      },
    },
    {
      // Owners' homes for sale lapse after 60 days unless renewed.
      name: "sale-listing-expiry",
      run: async (now) => {
        if (!isBrokerBidsEnabled()) return { skipped: "BROKER_BIDS_ENABLED is off" };
        const res = await SaleListing.updateMany(
          { status: "approved", expiresAt: { $lte: now } },
          { $set: { status: "expired" } },
        );
        return { expired: res.modifiedCount ?? 0 };
      },
    },
    {
      name: "sale-request-expiry",
      run: async (now) => {
        if (!isBrokerBidsEnabled()) return { skipped: "BROKER_BIDS_ENABLED is off" };
        return expireSaleRequests(now);
      },
    },
    {
      // Approved applicants who have not paid the move-in invoice by the end of the hold.
      name: "unpaid-move-ins",
      run: async (now) => remindUnpaidMoveIns(now),
    },
    {
      // Buyers' payment plans with developers: before, on and after the due date.
      name: "instalment-reminders",
      run: async (now) => runInstalmentReminders(now),
    },
    {
      // CRM (decision 2026-12-10): buyers without an account get reminders by email.
      name: "crm-client-reminders",
      run: async (now) => (await import("@/lib/crm/money")).runClientReminders(now),
    },
    {
      // CRM: the late penalty, only on projects where the developer switched it on.
      name: "crm-late-penalties",
      run: async (now) => (await import("@/lib/crm/money")).runLatePenalties(now),
    },
    {
      // CRM: bookings past the agreement date are flagged (never cancelled).
      name: "crm-agreement-flags",
      run: async (now) => (await import("@/lib/crm/stock")).flagLateAgreements(now),
    },
    {
      // CRM: leads nobody contacted within the project's alert hours.
      name: "crm-lead-alerts",
      run: async (now) => (await import("@/lib/crm/leads")).runLeadAlerts(now),
    },
    {
      // CRM: defects past their fix time.
      name: "crm-defect-alerts",
      run: async (now) => (await import("@/lib/crm/aftercare")).runDefectAlerts(now),
    },
    {
      // CRM: queued bulk email and SMS, one small batch per message.
      name: "crm-bulk-messages",
      run: async (now) => (await import("@/lib/crm/messages")).runBulkMessages(now, 15_000),
    },
    {
      // Photos of every property, on Find a Home or not yet: fingerprinted each
      // night, so new listings are compared with them too.
      name: "index-published-photos",
      run: async () => indexPublishedPhotos(),
    },
    {
      // Photos checked by an older version of the photo check are redone.
      name: "upgrade-photo-fingerprints",
      run: async () => upgradeFingerprints(),
    },
  ];
}
