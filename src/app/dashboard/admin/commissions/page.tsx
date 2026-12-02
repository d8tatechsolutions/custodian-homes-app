"use client";

import { CommissionManager } from "@/components/admin/CommissionManager";
import { DashboardShell } from "@/components/DashboardShell";
import { adminNav } from "@/config/dashboardNav";
import { useT } from "@/lib/i18n/client";

export default function AdminCommissionsPage() {
  const t = useT();
  return (
    <DashboardShell
      roleName="Owner"
      nav={adminNav}
      title={t("Commissions")}
      subtitle="Review and approve commission accruals for properties you manage. Payout execution is reserved for system administrators."
    >
      <CommissionManager canManagePayouts={false} />
    </DashboardShell>
  );
}
