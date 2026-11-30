"use client";

import { PropertyClaimsReview } from "@/components/admin/PropertyClaimsReview";
import { DashboardShell } from "@/components/DashboardShell";
import { systemAdminNav } from "@/config/dashboardNav";

const SystemAdminClaimsPage = () => (
  <DashboardShell
    roleName="System Administrator"
    nav={systemAdminNav}
    title="Property claims"
    subtitle="Owners who say an existing property is theirs. Approving gives them full management alongside the current owner."
  >
    <PropertyClaimsReview />
  </DashboardShell>
);

export default SystemAdminClaimsPage;
