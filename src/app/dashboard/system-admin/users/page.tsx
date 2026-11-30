"use client";

import { useState } from "react";
import { UserCodeLookup } from "@/components/admin/UserCodeLookup";
import { UserInviteCard } from "@/components/admin/UserInviteCard";
import { UserRoleManager } from "@/components/admin/UserRoleManager";
import { DashboardShell } from "@/components/DashboardShell";
import { systemAdminNav } from "@/config/dashboardNav";

const SystemAdminUsersPage = () => {
  const [refreshKey, setRefreshKey] = useState(0);
  return (
    <DashboardShell
      roleName="System Administrator"
      nav={systemAdminNav}
      title="Users & Roles"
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
