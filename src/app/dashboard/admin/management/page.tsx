"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { ManagementPanel } from "@/components/management/ManagementPanel";
import { adminNav } from "@/config/dashboardNav";

const AdminManagementPage = () => (
  <DashboardShell
    roleName="Owner"
    nav={adminNav}
    title="Management"
    subtitle="Property managers who run your properties, and the properties you run for others."
  >
    <ManagementPanel />
  </DashboardShell>
);

export default AdminManagementPage;
