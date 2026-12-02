"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { CaretakerPrivilegesTable } from "@/components/team/CaretakerPrivilegesTable";
import { systemAdminNav } from "@/config/dashboardNav";
import { useT } from "@/lib/i18n/client";

const SystemAdminCaretakersPage = () => {
  const t = useT();
  return (
    <DashboardShell
      roleName="System Administrator"
      nav={systemAdminNav}
      title={t("Caretakers")}
      subtitle="Configure privileges for every caretaker on the platform."
    >
      <CaretakerPrivilegesTable canAssign canSetAgent />
    </DashboardShell>
  );
};

export default SystemAdminCaretakersPage;
