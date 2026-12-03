"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { DevelopmentsPanel } from "@/components/developments/DevelopmentsPanel";
import { adminNav } from "@/config/dashboardNav";

const AdminDevelopmentsPage = () => (
  <DashboardShell
    roleName="Owner"
    nav={adminNav}
    title="Developments"
    subtitle="Projects for sale: prices, reservations, payment plans, updates and handover."
  >
    <DevelopmentsPanel />
  </DashboardShell>
);

export default AdminDevelopmentsPage;
