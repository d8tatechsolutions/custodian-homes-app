"use client";

import { CheckCircle2, Clock, FileText, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { TitleCell } from "@/components/common/TitleCell";

import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { DashNavItem } from "@/config/dashboardNav";
import {
  type ApplicationStatus,
  useApplicationMutations,
  useApplications,
} from "@/hooks/use-applications";
import { APPLICATION_STATUSES } from "@/lib/domain-enums";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { matchesQuery } from "@/lib/search";

interface Props {
  nav: DashNavItem[];
  roleName: string;
  canDecide?: boolean;
}

const statusClass: Record<ApplicationStatus, string> = {
  approved: "bg-success/15 text-success",
  pending: "bg-warning/15 text-warning",
  rejected: "bg-destructive/15 text-destructive",
};

export function ApplicationsView({ nav, roleName, canDecide = true }: Props) {
  const t = useT();
  const [statusFilter, setStatusFilter] = useState<"all" | ApplicationStatus>("pending");
  const [query, setQuery] = useState("");
  const { applications, loading, refetch } = useApplications(
    statusFilter === "all" ? undefined : { status: statusFilter },
  );
  // Unfiltered fetch so the stat cards reflect every status, not just the current filter.
  const { applications: allApplications, loading: allLoading } = useApplications();
  const { decide, pending } = useApplicationMutations();

  const statusCount = (status: ApplicationStatus) =>
    allApplications.filter((a) => a.status === status).length;

  const visible = applications.filter((a) =>
    matchesQuery(
      query,
      a.propertyTitle,
      a.unitName,
      a.applicantName,
      a.applicantEmail,
      a.message,
      a.status,
    ),
  );

  const act = async (id: string, status: ApplicationStatus) => {
    try {
      await decide(id, status);
      toast.success(`Application ${status}`);
      refetch();
    } catch (err) {
      toast.error(t("Could not update application"), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <DashboardShell
      roleName={roleName}
      nav={nav}
      title={t("Applications")}
      subtitle="Review tenancy applications and approve or reject them."
    >
      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <StatCard
          label="Total applications"
          value={allLoading ? "…" : allApplications.length}
          icon={FileText}
        />
        <StatCard
          label="Pending review"
          value={allLoading ? "…" : statusCount("pending")}
          icon={Clock}
        />
        <StatCard
          label="Approved"
          value={allLoading ? "…" : statusCount("approved")}
          icon={CheckCircle2}
        />
        <StatCard
          label="Rejected"
          value={allLoading ? "…" : statusCount("rejected")}
          icon={XCircle}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as "all" | ApplicationStatus)}
        >
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              <T>{"All statuses"}</T>
            </SelectItem>
            {APPLICATION_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                <T>{s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, " ")}</T>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t("Search applications…")}
          className="w-full sm:w-64"
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <T>{"Property"}</T>
              </TableHead>
              <TableHead>
                <T>{"Unit"}</T>
              </TableHead>
              <TableHead>
                <T>{"Applicant"}</T>
              </TableHead>
              <TableHead>
                <T>{"Contact"}</T>
              </TableHead>
              <TableHead>
                <T>{"Message"}</T>
              </TableHead>
              <TableHead>
                <T>{"Submitted"}</T>
              </TableHead>
              <TableHead>
                <T>{"Status"}</T>
              </TableHead>
              {canDecide && (
                <TableHead className="text-right">
                  <T>{"Actions"}</T>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                  <T>{"Loading applications…"}</T>
                </TableCell>
              </TableRow>
            ) : visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                  <FileText className="mx-auto mb-2 h-6 w-6 opacity-50" />
                  <T>{"No applications."}</T>
                </TableCell>
              </TableRow>
            ) : (
              visible.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-medium">
                    <TitleCell
                      detail={{
                        title: a.applicantName || "Application",
                        subtitle: [a.propertyTitle, a.unitName].filter(Boolean).join(" · "),
                        fields: [
                          { label: "Property", value: a.propertyTitle || "" },
                          { label: "Unit", value: a.unitName || "" },
                          { label: "Applicant", value: a.applicantName },
                          { label: "Email", value: a.applicantEmail },
                          {
                            label: "Submitted",
                            value: a.submittedAt ? formatDate(a.submittedAt) : "",
                          },
                          { label: "Status", value: a.status },
                          { label: "Message", value: a.message || "" },
                        ],
                      }}
                    >
                      {a.propertyTitle || "—"}
                    </TitleCell>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{a.unitName || "—"}</TableCell>
                  <TableCell className="text-muted-foreground">{a.applicantName}</TableCell>
                  <TableCell className="text-muted-foreground">{a.applicantEmail}</TableCell>
                  <TableCell className="max-w-xs truncate text-muted-foreground">
                    {a.message || "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {a.submittedAt ? formatDate(a.submittedAt) : "—"}
                  </TableCell>
                  <TableCell>
                    <Badge
                      className={`${statusClass[a.status]} gap-1 capitalize hover:opacity-100`}
                    >
                      <T>{a.status ?? ""}</T>
                    </Badge>
                  </TableCell>
                  {canDecide && (
                    <TableCell className="text-right">
                      {a.status === "pending" ? (
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            disabled={pending}
                            title={
                              a.unitId
                                ? "Approve the application and move the applicant into the requested unit."
                                : "Choose a unit before approving so the applicant is moved in."
                            }
                            onClick={() => act(a.id, "approved")}
                          >
                            <T>{a.unitId ? "Approve & move in" : "Admit"}</T>
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={() => act(a.id, "rejected")}
                          >
                            <T>{"Reject"}</T>
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          <T>{"Decided"}</T>
                        </span>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </DashboardShell>
  );
}
