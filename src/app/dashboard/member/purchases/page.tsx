"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { PurchasesPanel } from "@/components/developments/PurchasesPanel";
import { memberNav } from "@/config/dashboardNav";

export default function MemberPurchasesPage() {
  return (
    <DashboardShell
      roleName="Member"
      nav={memberNav}
      title="Purchases"
      subtitle="Homes you reserved in new developments, and your payment plans."
    >
      <PurchasesPanel />
    </DashboardShell>
  );
}
