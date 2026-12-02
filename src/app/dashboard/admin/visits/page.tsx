"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { VisitsView } from "@/components/visits/VisitsView";
import { adminNav } from "@/config/dashboardNav";

export default function AdminVisitsPage() {
  return (
    <DashboardShell
      roleName="Owner"
      nav={adminNav}
      title="Visits"
      subtitle="Visits to your properties: who is coming, and how it went."
    >
      <VisitsView mode="staff" />
    </DashboardShell>
  );
}
