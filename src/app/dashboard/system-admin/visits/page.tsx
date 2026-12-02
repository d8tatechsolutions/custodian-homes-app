"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { VisitsView } from "@/components/visits/VisitsView";
import { systemAdminNav } from "@/config/dashboardNav";

export default function SystemAdminVisitsPage() {
  return (
    <DashboardShell
      roleName="System Administrator"
      nav={systemAdminNav}
      title="Visits"
      subtitle="Every visit on the platform."
    >
      <VisitsView mode="staff" />
    </DashboardShell>
  );
}
