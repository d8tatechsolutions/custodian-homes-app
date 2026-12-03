"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { MemberApplicationsPanel } from "@/components/member/MemberApplicationsPanel";
import { memberNav } from "@/config/dashboardNav";

export default function MemberApplicationsPage() {
  return (
    <DashboardShell
      roleName="Member"
      nav={memberNav}
      title="Applications"
      subtitle="Homes you applied for, and the answers."
    >
      <MemberApplicationsPanel />
    </DashboardShell>
  );
}
