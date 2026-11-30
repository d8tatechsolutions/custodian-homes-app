"use client";

import { LeadsView } from "@/components/leads/LeadsView";
import { adminNav } from "@/config/dashboardNav";

const AdminLeadsPage = () => <LeadsView nav={adminNav} roleName="Owner" />;

export default AdminLeadsPage;
