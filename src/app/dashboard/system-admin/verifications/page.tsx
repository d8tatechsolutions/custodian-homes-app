"use client";

import { VerificationQueue } from "@/components/admin/VerificationQueue";
import { DashboardShell } from "@/components/DashboardShell";
import { systemAdminNav } from "@/config/dashboardNav";

const VerificationsPage = () => (
  <DashboardShell
    roleName="System Administrator"
    nav={systemAdminNav}
    title="Verifications"
    subtitle="Owners, property managers and developers waiting to be checked before their listings go public."
  >
    <VerificationQueue />
  </DashboardShell>
);

export default VerificationsPage;
