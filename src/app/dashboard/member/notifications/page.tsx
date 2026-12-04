"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { NotificationsList } from "@/components/notifications/NotificationsList";
import { memberNav } from "@/config/dashboardNav";

const MemberNotificationsPage = () => (
  <DashboardShell
    roleName="Member"
    nav={memberNav}
    title="Notifications"
    subtitle="Visits, applications, invitations and more."
  >
    <NotificationsList />
  </DashboardShell>
);

export default MemberNotificationsPage;
