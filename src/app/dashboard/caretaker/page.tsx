"use client";

import { ArrowRight, Building2, CheckCircle2, DoorOpen, Users } from "lucide-react";
import Link from "next/link";
import { LoadError } from "@/components/common/LoadError";
import { TitleCell } from "@/components/common/TitleCell";
import { DashboardShell } from "@/components/DashboardShell";
import { TodayCard } from "@/components/dashboard/TodayCard";
import { T } from "@/components/i18n/T";
import { StatCard } from "@/components/StatCard";
import { TeamRequestsInbox } from "@/components/team/TeamRequestsInbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useApplications } from "@/hooks/use-applications";
import { useAuth } from "@/hooks/use-auth";
import { useCaretakerNav } from "@/hooks/use-caretaker-nav";
import { useProperties } from "@/hooks/use-properties";
import { useTenants } from "@/hooks/use-tenants";
import { useUnitSummary } from "@/hooks/use-unit-summary";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isNotAssignedMessage } from "@/lib/not-assigned";
import { statusLabel } from "@/lib/status-labels";

/**
 * Caretaker overview. Everything here comes from the server, already limited
 * to the properties this caretaker is assigned to. Decisions on applications
 * and property changes happen on their own pages (linked below).
 */
const CaretakerDashboard = () => {
  const nav = useCaretakerNav();
  const t = useT();
  const { user } = useAuth();

  const { properties: listed, loading, error } = useProperties();
  // Same rule as the portfolio page, so both show the same numbers.
  const selfId = user?.id ?? "";
  const properties = listed.filter((p) => (p.caretakerIds ?? []).includes(selfId));
  // Tenants and applications need the "Manage tenants" privilege; without it the server
  // refuses them, so they are neither requested nor shown.
  const canTenants = (user?.privileges ?? []).includes("manage_tenants");
  const {
    tenants,
    loading: tenantsLoading,
    error: tenantsError,
  } = useTenants(undefined, { enabled: canTenants });
  const {
    applications,
    loading: requestsLoading,
    error: requestsError,
  } = useApplications({ status: "pending" }, { enabled: canTenants });

  // Occupied and vacant count units on the assigned properties (decision 2026-11-30).
  const units = useUnitSummary();
  const vacantOf = (id: string) => {
    const c = units.byProperty[id];
    return c ? `${c.available} / ${c.total}` : "—";
  };
  const activeTenants = tenants.filter((t) => t.status === "active").length;
  // The server answers "not assigned yet" to staff with no property at all.
  const notAssignedMessage = [error, tenantsError, requestsError].find(isNotAssignedMessage);
  const notAssigned = Boolean(notAssignedMessage);

  const displayName = user?.name?.split(" ")[0] ?? "Caretaker";

  return (
    <DashboardShell
      roleName="Caretaker"
      nav={nav}
      title={`Hello, ${displayName}`}
      subtitle="Manage your properties and tenant requests."
    >
      <TeamRequestsInbox />
      {selfId && !notAssigned ? <TodayCard userId={selfId} /> : null}
      <div className={`grid gap-4 ${canTenants ? "md:grid-cols-4" : "md:grid-cols-3"}`}>
        <StatCard
          label="Assigned properties"
          value={loading ? "…" : properties.length}
          icon={Building2}
          href="/dashboard/caretaker/portfolio"
        />
        {canTenants && (
          <StatCard
            label="Tenants"
            value={tenantsLoading ? "…" : activeTenants}
            icon={Users}
            href="/dashboard/caretaker/tenants"
          />
        )}
        <StatCard
          label="Occupied units"
          value={units.loading ? "…" : units.occupied}
          hint={units.loading ? undefined : t("of {total} units", { total: units.total })}
          icon={CheckCircle2}
          href="/dashboard/caretaker/portfolio"
        />
        <StatCard
          label="Vacant units"
          value={units.loading ? "…" : units.available}
          hint={
            units.loading
              ? undefined
              : units.maintenance > 0
                ? t("{count} under maintenance", { count: units.maintenance })
                : t("of {total} units", { total: units.total })
          }
          icon={DoorOpen}
          href="/dashboard/caretaker/portfolio"
        />
      </div>

      {notAssigned ? (
        <LoadError message={notAssignedMessage} className="mt-10" />
      ) : (
        <>
          {canTenants && (
            <div className="mt-10">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <h2 className="font-display text-2xl font-semibold tracking-tight">
                  <T>{"Pending requests"}</T>
                </h2>
                <Button asChild variant="outline" size="sm" className="rounded-full">
                  <Link href="/dashboard/caretaker/applications">
                    <T>{"Review applications"}</T>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
              <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        <T>{"Applicant"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Property"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Submitted"}</T>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {requestsLoading ? (
                      <TableRow>
                        <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                          <T>{"Loading requests…"}</T>
                        </TableCell>
                      </TableRow>
                    ) : applications.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                          <T>{"All caught up — no pending requests."}</T>
                        </TableCell>
                      </TableRow>
                    ) : (
                      applications.slice(0, 5).map((a) => (
                        <TableRow key={a.id}>
                          <TableCell className="font-medium">
                            <TitleCell
                              detail={{
                                title: a.applicantName,
                                fields: [
                                  { label: "Email", value: a.applicantEmail },
                                  { label: "Property", value: a.propertyTitle ?? "—" },
                                  ...(a.unitName ? [{ label: "Unit", value: a.unitName }] : []),
                                ],
                              }}
                            >
                              {a.applicantName}
                            </TitleCell>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {a.propertyTitle ?? "—"}
                            {a.unitName ? ` · ${a.unitName}` : ""}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {formatDate(a.submittedAt)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          <div className="mt-10">
            <h2 className="mb-4 font-display text-2xl font-semibold tracking-tight">
              <T>{"Property status"}</T>
            </h2>
            {error ? (
              <LoadError message={error} />
            ) : (
              <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        <T>{"Property"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Location"}</T>
                      </TableHead>
                      <TableHead className="whitespace-nowrap">
                        <T>{"Vacant units"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Status"}</T>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <TableRow>
                        <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                          <T>{"Loading properties…"}</T>
                        </TableCell>
                      </TableRow>
                    ) : properties.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                          <T>{"No properties assigned."}</T>
                        </TableCell>
                      </TableRow>
                    ) : (
                      properties.map((p) => (
                        <TableRow key={p._id}>
                          <TableCell className="font-medium">
                            <Link
                              href={`/dashboard/caretaker/portfolio/${p._id}/structure`}
                              className="hover:underline"
                            >
                              {p.title}
                            </Link>
                          </TableCell>
                          <TableCell className="text-muted-foreground">{p.location}</TableCell>
                          <TableCell className="whitespace-nowrap tabular-nums">
                            {vacantOf(p._id)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">
                              <T>{(statusLabel(p.status) || "—") ?? ""}</T>
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </>
      )}
    </DashboardShell>
  );
};

export default CaretakerDashboard;
