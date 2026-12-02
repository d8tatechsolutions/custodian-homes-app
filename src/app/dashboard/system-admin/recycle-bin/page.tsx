"use client";

import { RecycleBinManager } from "@/components/admin/RecycleBinManager";
import { DashboardShell } from "@/components/DashboardShell";
import { systemAdminNav } from "@/config/dashboardNav";
import { useT } from "@/lib/i18n/client";

const SystemAdminRecycleBinPage = () => {
  const t = useT();
  return (
    <DashboardShell
      roleName="System Administrator"
      nav={systemAdminNav}
      title={t("Recycle Bin")}
      subtitle="Restore records that were deleted, or remove them permanently."
    >
      <RecycleBinManager />
    </DashboardShell>
  );
};

export default SystemAdminRecycleBinPage;
