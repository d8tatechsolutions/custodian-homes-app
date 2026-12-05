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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Textarea } from "@/components/ui/textarea";
import type { DashNavItem } from "@/config/dashboardNav";
import {
  type ApplicationStatus,
  useApplicationMutations,
  useApplications,
} from "@/hooks/use-applications";
import type { Application } from "@/lib/applications";
import { APPLICATION_STATUSES } from "@/lib/domain-enums";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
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

  // Letting an approved applicant go before they paid (decision TEN-1).
  const [cancelling, setCancelling] = useState<Application | null>(null);
  const [reason, setReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const cancelMoveIn = async () => {
    if (!cancelling) return;
    setCancelBusy(true);
    try {
      const res = await fetch(`/api/v1/applications/${cancelling.id}/move-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", reason: reason.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not cancel the move-in");
      toast.success(t("Move-in cancelled. The unit is free again."));
      setCancelling(null);
      setReason("");
      refetch();
    } catch (err) {
      toast.error(t("Could not cancel the move-in"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setCancelBusy(false);
    }
  };

  const act = async (id: string, status: ApplicationStatus) => {
    try {
      await decide(id, status);
      toast.success(t(status === "approved" ? "Application approved" : "Application not accepted"));
      refetch();
    } catch (err) {
      toast.error(t("Could not update application"), {
        description: isUserFacingError(err) ? err.message : undefined,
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
                            title={t(
                              a.unitId
                                ? "Approve: the unit is held for them and a move-in invoice (deposit and first month) is sent. They move in when it is paid."
                                : "Approve without a unit: assign one from Tenants to move them in.",
                            )}
                            onClick={() => act(a.id, "approved")}
                          >
                            <T>{a.unitId ? "Approve" : "Admit"}</T>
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
                      ) : a.moveInStatus === "awaiting_payment" ? (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <span className="text-xs text-muted-foreground">
                            <T>{"Waiting for the move-in payment"}</T>
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={() => setCancelling(a)}
                          >
                            <T>{"Cancel move-in"}</T>
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          <T>{a.moveInStatus === "moved_in" ? "Moved in" : "Decided"}</T>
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
      <Dialog
        open={cancelling !== null}
        onOpenChange={(open) => !open && !cancelBusy && setCancelling(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Cancel move-in?"}</T>
            </DialogTitle>
            <DialogDescription>
              {t(
                "{name} has not paid the move-in invoice yet. The unit is released and the invoice voided.",
                {
                  name: cancelling?.applicantName ?? "",
                },
              )}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={reason}
            maxLength={500}
            placeholder={t("Reason (the applicant sees this)")}
            onChange={(e) => setReason(e.target.value)}
          />
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={cancelBusy} onClick={() => setCancelling(null)}>
              <T>{"Back"}</T>
            </Button>
            <Button
              disabled={cancelBusy || reason.trim().length < 3}
              onClick={() => void cancelMoveIn()}
            >
              <T>{"Cancel move-in"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardShell>
  );
}
