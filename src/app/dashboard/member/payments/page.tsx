"use client";

import { AccountPayments } from "@/components/payments/AccountPayments";
import { memberNav } from "@/config/dashboardNav";

export default function MemberPaymentsPage() {
  return <AccountPayments roleName="Member" nav={memberNav} />;
}
