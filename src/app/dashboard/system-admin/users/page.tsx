"use client";

import { useState } from "react";
import { UserCodeLookup } from "@/components/admin/UserCodeLookup";
import { UserInviteCard } from "@/components/admin/UserInviteCard";
import { UserRoleManager } from "@/components/admin/UserRoleManager";
import { DashboardShell } from "@/components/DashboardShell";
import { systemAdminNav } from "@/config/dashboardNav";
import { useT } from "@/lib/i18n/client";

const SystemAdminUsersPage = () => {
  const t = useT();
  const [refreshKey, setRefreshKey] = useState(0);
  return (
    <DashboardShell
      roleName="System Administrator"
      nav={systemAdminNav}
      title={t("Users & Roles")}
      subtitle="Manage platform users and their roles."
    >
      <UserInviteCard onCreated={() => setRefreshKey((k) => k + 1)} />
      <div className="my-6">
        <UserCodeLookup />
      </div>
      <UserRoleManager refreshKey={refreshKey} />
    </DashboardShell>
  );
};

export default SystemAdminUsersPage;
