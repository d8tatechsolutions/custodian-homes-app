"use client";

import { AuditHistoryView } from "@/components/audit/AuditHistoryView";
import { DashboardShell } from "@/components/DashboardShell";
import { memberNav } from "@/config/dashboardNav";

const MemberHistoryPage = () => (
  <DashboardShell
    roleName="Member"
    nav={memberNav}
    title="History"
    subtitle="Changes to your account."
  >
    <AuditHistoryView />
  </DashboardShell>
);

export default MemberHistoryPage;
