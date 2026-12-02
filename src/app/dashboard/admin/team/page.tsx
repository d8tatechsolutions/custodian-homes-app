"use client";

import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { CaretakerPrivilegesTable } from "@/components/team/CaretakerPrivilegesTable";
import { CustodianManager } from "@/components/team/CustodianManager";
import { PendingTeamRequests } from "@/components/team/PendingTeamRequests";
import { TeamInviteCard } from "@/components/team/TeamInviteCard";
import { adminNav } from "@/config/dashboardNav";
import { useT } from "@/lib/i18n/client";

const AdminTeamPage = () => {
  const t = useT();
  return (
    <DashboardShell
      roleName="Owner"
      nav={adminNav}
      title={t("Team")}
      subtitle="Invite custodians and caretakers, assign privileges, and control what each team member can do."
    >
      <div className="space-y-10">
        <TeamInviteCard allowedRoles={["custodian", "caretaker"]} />
        <PendingTeamRequests />
        <CustodianManager />
        <div>
          <h3 className="mb-4 font-display text-lg">
            <T>{"Caretaker privileges"}</T>
          </h3>
          <CaretakerPrivilegesTable canAssign canSetAgent canRemove />
        </div>
      </div>
    </DashboardShell>
  );
};

export default AdminTeamPage;
