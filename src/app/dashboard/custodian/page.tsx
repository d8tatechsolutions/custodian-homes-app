"use client";

import { Building2, CheckCircle2, DoorOpen, TrendingUp } from "lucide-react";
import Link from "next/link";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { StatCard } from "@/components/StatCard";
import { TeamRequestsInbox } from "@/components/team/TeamRequestsInbox";
import { Button } from "@/components/ui/button";
import { custodianNav as nav } from "@/config/dashboardNav";
import { useProperties } from "@/hooks/use-properties";
import { useUnitSummary } from "@/hooks/use-unit-summary";
import { useT } from "@/lib/i18n/client";

const CustodianDashboard = () => {
  const t = useT();
  const { properties, loading } = useProperties();
  // Exact counts over every unit in scope (the units list stops at its first page).
  const units = useUnitSummary();
  const unitsLoading = units.loading;
  const occupancy = units.total > 0 ? Math.round((units.occupied / units.total) * 100) : 0;

  return (
    <DashboardShell
      roleName="Custodian"
      nav={nav}
      title={t("Custodian overview")}
      subtitle="Manage the owner's portfolio on their behalf."
    >
      <TeamRequestsInbox />
      <div className="mb-6 flex justify-end">
        <Button asChild className="rounded-full">
          <Link href="/dashboard/custodian/portfolio">
            <T>{"Manage portfolio"}</T>
          </Link>
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-4 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard
          label="Properties"
          value={loading ? "..." : properties.length}
          icon={Building2}
          href="/dashboard/custodian/portfolio"
        />
        <StatCard
          label="Vacant units"
          value={unitsLoading ? "..." : units.available}
          hint={unitsLoading ? undefined : t("of {total} units", { total: units.total })}
          icon={DoorOpen}
          href="/dashboard/custodian/units"
        />
        <StatCard
          label="Occupied units"
          value={unitsLoading ? "..." : units.occupied}
          hint={
            unitsLoading || units.maintenance === 0
              ? undefined
              : t("{count} under maintenance", { count: units.maintenance })
          }
          icon={CheckCircle2}
          href="/dashboard/custodian/units"
        />
        <StatCard
          label="Occupancy"
          value={unitsLoading ? "..." : `${occupancy}%`}
          icon={TrendingUp}
          href="/dashboard/custodian/units"
        />
      </div>
    </DashboardShell>
  );
};

export default CustodianDashboard;
