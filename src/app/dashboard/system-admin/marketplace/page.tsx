"use client";

import { SystemBrokersDirectory } from "@/components/brokers/SystemBrokersDirectory";
import { DashboardShell } from "@/components/DashboardShell";
import { SystemPropertyReview } from "@/components/listing-check/SystemPropertyReview";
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
      subtitle="An automatic check publishes listings. Review what it sends to you, spot-check live listings, and manage brokers and owners."
    >
      <div className="space-y-10">
        <SystemPropertyReview />
        {loading ? null : flags.brokerBids ? (
          <>
            <SystemSalesReview />
            <SystemBrokersDirectory />
          </>
        ) : null}
      </div>
    </DashboardShell>
  );
}
