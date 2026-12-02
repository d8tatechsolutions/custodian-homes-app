"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { VisitsView } from "@/components/visits/VisitsView";
import { custodianNav } from "@/config/dashboardNav";

export default function CustodianVisitsPage() {
  return (
    <DashboardShell
      roleName="Custodian"
      nav={custodianNav}
      title="Visits"
      subtitle="Visits to the properties you run: who is coming, and how it went."
    >
      <VisitsView mode="staff" />
    </DashboardShell>
  );
}
