"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { OwnerSalesManager } from "@/components/sales/OwnerSalesManager";
import { adminNav } from "@/config/dashboardNav";
import { useReleaseFlags } from "@/hooks/use-fx";
import { useT } from "@/lib/i18n/client";

export default function AdminSalesPage() {
  const t = useT();
  const { flags, loading } = useReleaseFlags();
  return (
    <DashboardShell
      roleName="Owner"
      nav={adminNav}
      title={t("Homes for sale")}
      subtitle="Sell a property or a unit you own on the Marketplace."
    >
      {loading ? null : flags.brokerBids ? (
        <OwnerSalesManager />
      ) : (
        <p className="text-sm text-muted-foreground">
          <T>{"This page is not available yet."}</T>
        </p>
      )}
    </DashboardShell>
  );
}
