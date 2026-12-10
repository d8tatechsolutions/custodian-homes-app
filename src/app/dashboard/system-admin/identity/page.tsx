"use client";

import { IdentityReviews } from "@/components/admin/IdentityReviews";
import { DashboardShell } from "@/components/DashboardShell";
import { systemAdminNav } from "@/config/dashboardNav";

const SystemAdminIdentityPage = () => (
  <DashboardShell
    roleName="System Administrator"
    nav={systemAdminNav}
    title="Identity checks"
    subtitle="Checks the automatic check could not decide, for example one document on two accounts."
  >
    <IdentityReviews />
  </DashboardShell>
);

export default SystemAdminIdentityPage;
