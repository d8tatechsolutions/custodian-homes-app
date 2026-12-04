"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { PurchasesPanel } from "@/components/developments/PurchasesPanel";
import { tenantNav } from "@/config/dashboardNav";

export default function TenantPurchasesPage() {
  return (
    <DashboardShell
      roleName="Tenant"
      nav={tenantNav}
      title="Purchases"
      subtitle="Homes you reserved in new developments, and your payment plans."
    >
      <PurchasesPanel />
    </DashboardShell>
  );
}
