"use client";

import { SystemBrokersDirectory } from "@/components/brokers/SystemBrokersDirectory";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { SystemSalesReview } from "@/components/sales/SystemSalesReview";
import { systemAdminNav } from "@/config/dashboardNav";
import { useReleaseFlags } from "@/hooks/use-fx";
import { useT } from "@/lib/i18n/client";

export default function SystemAdminMarketplacePage() {
  const t = useT();
  const { flags, loading } = useReleaseFlags();
  return (
    <DashboardShell
      roleName="System Administrator"
      nav={systemAdminNav}
      title={t("Brokers & Listings")}
      subtitle="Approve owners' homes for sale and brokers' own listings, review possible duplicates, and manage brokers and owners."
    >
      {loading ? null : flags.brokerBids ? (
        <div className="space-y-10">
          <SystemSalesReview />
          <SystemBrokersDirectory />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          <T>{"This page is not available yet."}</T>
        </p>
      )}
    </DashboardShell>
  );
}
