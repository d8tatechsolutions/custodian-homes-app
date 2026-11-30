"use client";

import { useState } from "react";
import { LoadError } from "@/components/common/LoadError";
import { hasCaretakerPrivilege } from "@/components/common/NoAccessPage";
import { StaffAnnouncementsPanel } from "@/components/communications/StaffAnnouncementsPanel";
import { StaffChatPanel } from "@/components/communications/StaffChatPanel";
import { DashboardShell } from "@/components/DashboardShell";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/use-auth";
import { useCaretakerNav } from "@/hooks/use-caretaker-nav";
import { NO_ACCESS_MESSAGE } from "@/lib/not-assigned";

type Tab = "chat" | "announcements";

const CaretakerCommunicationsPage = () => {
  const nav = useCaretakerNav();
  const [tab, setTab] = useState<Tab>("chat");
  const { user } = useAuth();
  // Messages need "Send messages"; announcements need "Manage announcements".
  const canChat = hasCaretakerPrivilege(user, "send_messages");
  const canAnnounce = hasCaretakerPrivilege(user, "manage_announcements");
  const notice = <LoadError message={NO_ACCESS_MESSAGE} />;

  return (
    <DashboardShell
      roleName="Caretaker"
      nav={nav}
      title="Communications"
      subtitle="Reply to tenants and post announcements for your properties."
    >
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList>
          <TabsTrigger value="chat">Messages</TabsTrigger>
          <TabsTrigger value="announcements">Announcements</TabsTrigger>
        </TabsList>
        <TabsContent value="chat" className="mt-6">
          {canChat ? <StaffChatPanel /> : notice}
        </TabsContent>
        <TabsContent value="announcements" className="mt-6">
          {canAnnounce ? <StaffAnnouncementsPanel /> : notice}
        </TabsContent>
      </Tabs>
    </DashboardShell>
  );
};

export default CaretakerCommunicationsPage;
