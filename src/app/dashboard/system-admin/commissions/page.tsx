"use client";

import { CommissionManager } from "@/components/admin/CommissionManager";
import { DashboardShell } from "@/components/DashboardShell";
import { systemAdminNav } from "@/config/dashboardNav";
import { useT } from "@/lib/i18n/client";

export default function SystemAdminCommissionsPage() {
  const t = useT();
  return (
    <DashboardShell
      roleName="System Administrator"
      nav={systemAdminNav}
      title={t("Commissions")}
      subtitle="Review shadow accruals, approve payouts, and execute controlled broker settlements."
    >
      <CommissionManager />
    </DashboardShell>
  );
}
