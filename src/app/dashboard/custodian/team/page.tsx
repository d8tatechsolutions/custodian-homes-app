"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { CaretakerPrivilegesTable } from "@/components/team/CaretakerPrivilegesTable";
import { PendingTeamRequests } from "@/components/team/PendingTeamRequests";
import { TeamInviteCard } from "@/components/team/TeamInviteCard";
import { custodianNav } from "@/config/dashboardNav";
import { useAuth } from "@/hooks/use-auth";
import { useT } from "@/lib/i18n/client";

const CustodianTeamPage = () => {
  const t = useT();
  const { user } = useAuth();
  const canAssign =
    user?.role === "custodian" && (user.privileges ?? []).includes("assign_privileges");

  return (
    <DashboardShell
      roleName="Custodian"
      nav={custodianNav}
      title={t("Team")}
      subtitle="Invite caretakers and, if you are a privileged custodian, control what they can do across your owner's portfolio."
    >
      <div className="space-y-10">
        <TeamInviteCard allowedRoles={["caretaker"]} />
        <PendingTeamRequests />
        <CaretakerPrivilegesTable canAssign={canAssign} canRemove={canAssign} />
      </div>
    </DashboardShell>
  );
};

export default CustodianTeamPage;
