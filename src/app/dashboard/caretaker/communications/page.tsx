"use client";

import { useState } from "react";
import { LoadError } from "@/components/common/LoadError";
import { hasCaretakerPrivilege } from "@/components/common/NoAccessPage";
import { StaffAnnouncementsPanel } from "@/components/communications/StaffAnnouncementsPanel";
import { StaffChatPanel } from "@/components/communications/StaffChatPanel";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/use-auth";
import { useCaretakerNav } from "@/hooks/use-caretaker-nav";
import { useT } from "@/lib/i18n/client";
import { NO_ACCESS_MESSAGE } from "@/lib/not-assigned";

type Tab = "chat" | "announcements";

const CaretakerCommunicationsPage = () => {
  const t = useT();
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
      title={t("Communications")}
      subtitle="Reply to tenants and post announcements for your properties."
    >
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList>
          <TabsTrigger value="chat">
            <T>{"Messages"}</T>
          </TabsTrigger>
          <TabsTrigger value="announcements">
            <T>{"Announcements"}</T>
          </TabsTrigger>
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
