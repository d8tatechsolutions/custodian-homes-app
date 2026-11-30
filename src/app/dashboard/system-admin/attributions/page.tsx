"use client";

import { AttributionsPanel } from "@/components/brokers/AttributionsPanel";
import { DashboardShell } from "@/components/DashboardShell";
import { systemAdminNav } from "@/config/dashboardNav";

const SystemAdminAttributionsPage = () => (
  <DashboardShell
    roleName="System Administrator"
    nav={systemAdminNav}
    title="Attributions"
    subtitle="Who gets the credit, and so the commission, for each tenancy. Resolve disputes here."
  >
    <AttributionsPanel canDispute />
  </DashboardShell>
);

export default SystemAdminAttributionsPage;
