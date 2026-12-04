"use client";

import { CalendarClock, CheckCircle2, Clock, FileText, Search } from "lucide-react";
import Link from "next/link";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { MemberApplicationsPanel } from "@/components/member/MemberApplicationsPanel";
import { TenancyRequestsInbox } from "@/components/member/TenancyRequestsInbox";
import { RecentlyViewedProperties } from "@/components/property/RecentlyViewedProperties";
import { StatCard } from "@/components/StatCard";
import { TeamRequestsInbox } from "@/components/team/TeamRequestsInbox";
import { Button } from "@/components/ui/button";
import { memberNav } from "@/config/dashboardNav";
import { useApplications } from "@/hooks/use-applications";
import { useAuth } from "@/hooks/use-auth";
import { useT } from "@/lib/i18n/client";

/**
 * A member's home (decision 2026-12-03): invitations to answer, their
 * applications, and a way back to Find a Home and the Marketplace.
 */
export default function MemberDashboard() {
  const t = useT();
  const { user } = useAuth();
  const { applications } = useApplications();
  const pendingCount = applications.filter((a) => a.status === "pending").length;
  const approvedCount = applications.filter((a) => a.status === "approved").length;

  return (
    <DashboardShell
      roleName="Member"
      nav={memberNav}
      title={user?.name ? t("Welcome back, {name}", { name: user.name }) : t("Welcome back")}
      subtitle="Find a home, book visits and follow your applications."
    >
      <TenancyRequestsInbox />
      <TeamRequestsInbox />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-3 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard
          label="Applications"
          value={applications.length}
          icon={FileText}
          href="/dashboard/member/applications"
        />
        <StatCard
          label="Pending review"
          value={pendingCount}
          icon={Clock}
          href="/dashboard/member/applications"
        />
        <StatCard
          label="Approved"
          value={approvedCount}
          icon={CheckCircle2}
          href="/dashboard/member/applications"
        />
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <Button
          asChild
          variant="outline"
          className="h-auto justify-start whitespace-normal rounded-2xl p-4"
        >
          <Link href="/properties">
            <Search className="mr-3 h-5 w-5 shrink-0 text-primary" />
            <span className="min-w-0 text-left">
              <span className="block font-medium">
                <T>{"Find a Home"}</T>
              </span>
              <span className="block text-xs text-muted-foreground">
                <T>{"Homes to rent, with visits you can book."}</T>
              </span>
            </span>
          </Link>
        </Button>
        <Button
          asChild
          variant="outline"
          className="h-auto justify-start whitespace-normal rounded-2xl p-4"
        >
          <Link href="/dashboard/member/visits">
            <CalendarClock className="mr-3 h-5 w-5 shrink-0 text-primary" />
            <span className="min-w-0 text-left">
              <span className="block font-medium">
                <T>{"Your visits"}</T>
              </span>
              <span className="block text-xs text-muted-foreground">
                <T>{"Homes you're going to see, and the ones you've seen."}</T>
              </span>
            </span>
          </Link>
        </Button>
      </div>

      <div className="mt-10">
        <h2 className="mb-4 font-display text-2xl font-semibold tracking-tight">
          <T>{"Your applications"}</T>
        </h2>
        <MemberApplicationsPanel limit={5} />
      </div>

      <div className="mt-12">
        <RecentlyViewedProperties />
      </div>
    </DashboardShell>
  );
}
