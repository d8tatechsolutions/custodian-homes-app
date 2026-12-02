"use client";

import { PropertyTypeManager } from "@/components/admin/PropertyTypeManager";
import { DashboardShell } from "@/components/DashboardShell";
import { systemAdminNav } from "@/config/dashboardNav";
import { useT } from "@/lib/i18n/client";

const SystemAdminPropertyTypesPage = () => {
  const t = useT();
  return (
    <DashboardShell
      roleName="System Administrator"
      nav={systemAdminNav}
      title={t("Property Types")}
      subtitle="Manage the platform-wide list of property types."
    >
      <PropertyTypeManager />
    </DashboardShell>
  );
};

export default SystemAdminPropertyTypesPage;
