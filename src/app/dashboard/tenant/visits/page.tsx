"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { VisitsView } from "@/components/visits/VisitsView";
import { tenantNav } from "@/config/dashboardNav";

export default function TenantVisitsPage() {
  return (
    <DashboardShell
      roleName="Tenant"
      nav={tenantNav}
      title="Visits"
      subtitle="Homes you're going to see, and the ones you've seen."
    >
      <VisitsView mode="tenant" />
    </DashboardShell>
  );
}
