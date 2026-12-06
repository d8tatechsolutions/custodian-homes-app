"use client";

import { ArrowLeftRight, Clock, LogIn, LogOut } from "lucide-react";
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
  type MoveRequest,
  type MoveRequestStatus,
  useMoveRequestMutations,
  useMoveRequests,
} from "@/hooks/use-move-requests";
import { MOVE_REQUEST_STATUSES } from "@/lib/domain-enums";
import { blockLabel } from "@/lib/floor-names";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { matchesQuery } from "@/lib/search";

interface Props {
  nav: DashNavItem[];
  roleName: string;
  canDecide?: boolean;
}

export function MoveRequestsView({ nav, roleName, canDecide = true }: Props) {
  const t = useT();
  const [statusFilter, setStatusFilter] = useState<"all" | MoveRequestStatus>("pending");
  const [query, setQuery] = useState("");
  const { moveRequests, loading, refetch } = useMoveRequests(
    statusFilter === "all" ? undefined : { status: statusFilter },
  );
  // Unfiltered fetch so the stat cards reflect every status, not just the current filter.
  const { moveRequests: allRequests, loading: allLoading } = useMoveRequests();
  const { decide, pending } = useMoveRequestMutations();

  const countBy = (fn: (mr: MoveRequest) => boolean) => allRequests.filter(fn).length;

  const visible = moveRequests.filter((mr) =>
    matchesQuery(
      query,
      mr.type,
      mr.requestedByRole,
      mr.propertyTitle,
      mr.requestedByName,
      mr.note,
      mr.status,
    ),
  );

  const act = async (id: string, status: MoveRequestStatus) => {
    try {
      await decide(id, status);
      toast.success(
        status === "approved"
          ? t("Move request approved")
          : status === "rejected"
            ? t("Move request rejected")
            : status === "cancelled"
              ? t("Move request cancelled")
              : t("Move request updated"),
      );
      refetch();
    } catch (err) {
      toast.error(t("Could not update move request"), {
        description: isUserFacingError(err) ? err.message : undefined,
      });
    }
  };

  return (
    <DashboardShell
      roleName={roleName}
      nav={nav}
      title={t("Move Requests")}
      subtitle="Approve or reject tenant move-in and move-out requests."
    >
      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <StatCard
          label="Total requests"
          value={allLoading ? "…" : allRequests.length}
          icon={ArrowLeftRight}
        />
        <StatCard
          label="Pending review"
          value={allLoading ? "…" : countBy((mr) => mr.status === "pending")}
          icon={Clock}
        />
        <StatCard
          label="Move-ins"
          value={allLoading ? "…" : countBy((mr) => mr.type === "move-in")}
          icon={LogIn}
        />
        <StatCard
          label="Move-outs"
          value={allLoading ? "…" : countBy((mr) => mr.type === "move-out")}
          icon={LogOut}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as "all" | MoveRequestStatus)}
        >
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              <T>{"All statuses"}</T>
            </SelectItem>
            {MOVE_REQUEST_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                <T>{s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, " ")}</T>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t("Search requests…")}
          className="w-full sm:w-64"
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <T>{"Type"}</T>
              </TableHead>
              <TableHead>
                <T>{"Unit"}</T>
              </TableHead>
              <TableHead>
                <T>{"Property"}</T>
              </TableHead>
              <TableHead>
                <T>{"Requested by"}</T>
              </TableHead>
              <TableHead>
                <T>{"Date"}</T>
              </TableHead>
              <TableHead>
                <T>{"Note"}</T>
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
                  <T>{"Loading move requests…"}</T>
                </TableCell>
              </TableRow>
            ) : visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                  <ArrowLeftRight className="mx-auto mb-2 h-6 w-6 opacity-50" />
                  <T>{"No move requests."}</T>
                </TableCell>
              </TableRow>
            ) : (
              visible.map((mr) => (
                <TableRow key={mr._id}>
                  <TableCell className="font-medium capitalize">
                    <TitleCell
                      className="capitalize"
                      detail={{
                        title: `Move ${mr.type} request`,
                        subtitle: mr.propertyTitle || undefined,
                        fields: [
                          {
                            label: "Unit",
                            value: mr.unitName
                              ? `${mr.unitName}${mr.blockName ? ` · ${blockLabel(mr.blockName)}` : ""}`
                              : "",
                          },
                          { label: "Property", value: mr.propertyTitle || "" },
                          {
                            label: "Requested by",
                            value: mr.requestedByName || mr.requestedByRole,
                          },
                          {
                            label: "Date",
                            value: mr.requestedDate ? formatDate(mr.requestedDate) : "",
                          },
                          { label: "Status", value: mr.status },
                          { label: "Note", value: mr.note || "" },
                        ],
                      }}
                    >
                      <T>{mr.type}</T>
                    </TitleCell>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {mr.unitName
                      ? `${mr.unitName}${mr.blockName ? ` · ${blockLabel(mr.blockName)}` : ""}`
                      : "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">{mr.propertyTitle || "—"}</TableCell>
                  <TableCell className="capitalize text-muted-foreground">
                    {mr.requestedByName || mr.requestedByRole}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {mr.requestedDate ? formatDate(mr.requestedDate) : "—"}
                  </TableCell>
                  <TableCell className="max-w-xs truncate text-muted-foreground">
                    {mr.note || "—"}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="capitalize">
                      <T>{mr.status ?? ""}</T>
                    </Badge>
                  </TableCell>
                  {canDecide && (
                    <TableCell className="text-right">
                      {mr.status === "pending" ? (
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            disabled={pending}
                            onClick={() => act(mr._id, "approved")}
                          >
                            <T>{"Approve"}</T>
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={() => act(mr._id, "rejected")}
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
