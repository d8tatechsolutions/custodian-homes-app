"use client";

import { ArrowLeftRight, Clock, LogIn, LogOut } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { TitleCell } from "@/components/common/TitleCell";

import { DashboardShell } from "@/components/DashboardShell";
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
import { matchesQuery } from "@/lib/search";

interface Props {
  nav: DashNavItem[];
  roleName: string;
  canDecide?: boolean;
}

export function MoveRequestsView({ nav, roleName, canDecide = true }: Props) {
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
      toast.success(`Move request ${status}`);
      refetch();
    } catch (err) {
      toast.error("Could not update move request", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <DashboardShell
      roleName={roleName}
      nav={nav}
      title="Move Requests"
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
            <SelectItem value="all">All statuses</SelectItem>
            {MOVE_REQUEST_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, " ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search requests…"
          className="w-full sm:w-64"
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Type</TableHead>
              <TableHead>Unit</TableHead>
              <TableHead>Property</TableHead>
              <TableHead>Requested by</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Note</TableHead>
              <TableHead>Status</TableHead>
              {canDecide && <TableHead className="text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                  Loading move requests…
                </TableCell>
              </TableRow>
            ) : visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                  <ArrowLeftRight className="mx-auto mb-2 h-6 w-6 opacity-50" />
                  No move requests.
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
                      {mr.type}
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
                      {mr.status}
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
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={() => act(mr._id, "rejected")}
                          >
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Decided</span>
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
