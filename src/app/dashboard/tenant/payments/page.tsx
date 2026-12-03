"use client";

import { AccountPayments } from "@/components/payments/AccountPayments";
import { tenantNav } from "@/config/dashboardNav";

export default function TenantPaymentsPage() {
  return <AccountPayments roleName="Tenant" nav={tenantNav} />;
}
