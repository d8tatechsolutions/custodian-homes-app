"use client";

import { PropertyAccessView } from "@/components/access/PropertyAccessView";
import { DashboardShell } from "@/components/DashboardShell";
import { adminNav } from "@/config/dashboardNav";

const AdminAccessPage = () => (
  <DashboardShell
    roleName="Owner"
    nav={adminNav}
    title="Access"
    subtitle="Who can manage each of your properties, and when access was given or ended."
  >
    <PropertyAccessView />
  </DashboardShell>
);

export default AdminAccessPage;
