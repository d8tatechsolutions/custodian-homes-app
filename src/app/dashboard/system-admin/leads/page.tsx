"use client";

import { LeadsView } from "@/components/leads/LeadsView";
import { systemAdminNav } from "@/config/dashboardNav";

// The system admin reviews every owner's leads; owners and custodians add them.
const SystemAdminLeadsPage = () => (
  <LeadsView nav={systemAdminNav} roleName="System Administrator" canAdd={false} />
);

export default SystemAdminLeadsPage;
