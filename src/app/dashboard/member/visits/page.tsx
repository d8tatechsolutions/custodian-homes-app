"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { VisitsView } from "@/components/visits/VisitsView";
import { memberNav } from "@/config/dashboardNav";

export default function MemberVisitsPage() {
  return (
    <DashboardShell
      roleName="Member"
      nav={memberNav}
      title="Visits"
      subtitle="Homes you're going to see, and the ones you've seen."
    >
      <VisitsView mode="tenant" />
    </DashboardShell>
  );
}
