"use client";

import { ChatInbox } from "@/components/chat/ChatInbox";
import { MarketingAnnouncementCard } from "@/components/communications/MarketingAnnouncementCard";
import { DashboardShell } from "@/components/DashboardShell";
import { systemAdminNav as nav } from "@/config/dashboardNav";

const SystemAdminCommunicationsPage = () => (
  <DashboardShell
    roleName="System Administrator"
    nav={nav}
    title="Communications"
    subtitle="Conversations you participate in across the platform."
  >
    <MarketingAnnouncementCard />
    <ChatInbox canStartConversation emptyHint="Your conversations appear here." />
  </DashboardShell>
);

export default SystemAdminCommunicationsPage;
