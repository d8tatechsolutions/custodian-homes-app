"use client";

import { LeadsView } from "@/components/leads/LeadsView";
import { custodianNav } from "@/config/dashboardNav";

const CustodianLeadsPage = () => <LeadsView nav={custodianNav} roleName="Custodian" />;

export default CustodianLeadsPage;
