"use client";

import { CheckCircle2, Clock, FileText, LogIn, LogOut, Plus, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { TitleCell } from "@/components/common/TitleCell";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useApplicationMutations, useTenantApplications } from "@/hooks/use-applications";
import { useAuth } from "@/hooks/use-auth";
import { useMoveRequestMutations, useMoveRequests } from "@/hooks/use-move-requests";
import { useMyTenancy } from "@/hooks/use-my-tenancy";
import type { Unit } from "@/hooks/use-units";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { matchesQuery } from "@/lib/search";

type UnifiedStatus = "pending" | "approved" | "rejected" | "cancelled";
type Filter = "all" | UnifiedStatus;

interface UnifiedRow {
  id: string;
  kind: "application" | "move-in" | "move-out";
  detail: string;
  unitLabel: string;
  status: UnifiedStatus;
  submittedAt?: string;
  note: string;
  decisionNote: string;
  decidedAt?: string;
  href?: string;
  withdraw?: { id: string; title: string };
}

const statusIcon: Record<UnifiedStatus, React.ReactNode> = {
  approved: <CheckCircle2 className="h-3.5 w-3.5" />,
  pending: <Clock className="h-3.5 w-3.5" />,
  rejected: <XCircle className="h-3.5 w-3.5" />,
  cancelled: <XCircle className="h-3.5 w-3.5" />,
};

const statusClass: Record<UnifiedStatus, string> = {
  approved: "bg-success/15 text-success",
  pending: "bg-warning/15 text-warning",
  rejected: "bg-destructive/15 text-destructive",
  cancelled: "bg-muted text-muted-foreground",
};

/** One list of everything the tenant has asked their manager for. */
export function TenantRequestsPanel() {
  const t = useT();
  const { user } = useAuth();
  const { applications, refresh } = useTenantApplications(user?.email);
  const { withdraw, pending: withdrawPending } = useApplicationMutations();
  const { moveRequests, loading, refetch } = useMoveRequests();
  const { create, pending: createPending } = useMoveRequestMutations();
  const { tenancies: tenanciesRaw, tenancy: primaryTenancy } = useMyTenancy();
  const tenancies = tenanciesRaw ?? (primaryTenancy ? [primaryTenancy] : []);

  const propertyIds = useMemo(
    () => [...new Set(tenancies.map((t) => t.propertyId).filter(Boolean))],
    [tenancies],
  );
  const primaryPropertyId = propertyIds[0] ?? "";

  const [units, setUnits] = useState<Unit[]>([]);
  // The id list is rebuilt every render; key the fetch on its contents so it
  // only reruns when the tenant's properties actually change.
  const propertyKey = propertyIds.join(",");
  useEffect(() => {
    const ids = propertyKey ? propertyKey.split(",") : [];
    if (ids.length === 0) {
      setUnits([]);
      return;
    }
    let cancelled = false;
    Promise.all(
      ids.map((pid) =>
        fetch(`/api/v1/units?propertyId=${encodeURIComponent(pid)}`)
          .then((r) => r.json())
          .then((j) => (Array.isArray(j?.data) ? (j.data as Unit[]) : []))
          .catch(() => [] as Unit[]),
      ),
    ).then((results) => {
      if (!cancelled) setUnits(results.flat());
    });
    return () => {
      cancelled = true;
    };
  }, [propertyKey]);

  const propertyId = primaryPropertyId;
  const noticeDays =
    tenancies.find((x) => x.propertyId === propertyId)?.noticeDays ??
    primaryTenancy?.noticeDays ??
    30;
  const earliestMoveOut = useMemo(() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + noticeDays);
    return d.toISOString().slice(0, 10);
  }, [noticeDays]);

  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [moveOutNote, setMoveOutNote] = useState("");
  const [moveOutDate, setMoveOutDate] = useState("");
  const [moveInUnitId, setMoveInUnitId] = useState("");
  const [moveInNote, setMoveInNote] = useState("");

  // A unit is "mine" if it is unlinked (legacy) or contains my userId.
  const occupiedUnit = units.find(
    (u) =>
      u.status === "occupied" &&
      (u.tenantId.length === 0 || u.tenantId.includes(primaryTenancy?.userId ?? "")),
  );
  const availableUnits = units.filter((u) => u.status === "available");

  const hasPendingMoveOut = moveRequests.some(
    (mr) => mr.type === "move-out" && mr.status === "pending",
  );
  const hasPendingMoveIn = moveRequests.some(
    (mr) => mr.type === "move-in" && mr.status === "pending",
  );

  const rows = useMemo<UnifiedRow[]>(() => {
    const applicationRows: UnifiedRow[] = applications.map((app) => ({
      id: `application-${app.id}`,
      kind: "application",
      detail: app.propertyTitle ?? "",
      unitLabel: app.unitName ? `Unit ${app.unitName}` : "",
      status: app.status,
      submittedAt: app.submittedAt,
      note: "",
      decisionNote: "",
      decidedAt: app.decidedAt,
      href: `/properties/${app.propertyId}`,
      withdraw:
        app.status === "pending" ? { id: app.id, title: app.propertyTitle ?? "" } : undefined,
    }));
    const moveRows: UnifiedRow[] = moveRequests.map((mr) => ({
      id: `move-${mr._id}`,
      kind: mr.type,
      detail: mr.unitName ? `${mr.unitName}${mr.blockName ? ` · ${mr.blockName}` : ""}` : "—",
      unitLabel: mr.unitName ? `Unit ${mr.unitName}` : "",
      status: mr.status,
      submittedAt: mr.requestedDate,
      note: mr.note,
      decisionNote: mr.decisionNote,
      decidedAt: mr.decidedAt,
    }));
    return [...applicationRows, ...moveRows].sort((a, b) =>
      (b.submittedAt ?? "").localeCompare(a.submittedAt ?? ""),
    );
  }, [applications, moveRequests]);

  const pendingCount = rows.filter((r) => r.status === "pending").length;
  const approvedCount = rows.filter((r) => r.status === "approved").length;
  const visible = (filter === "all" ? rows : rows.filter((r) => r.status === filter)).filter((r) =>
    matchesQuery(query, r.detail, r.unitLabel, r.status, r.note),
  );

  const handleWithdraw = async (id: string, title: string) => {
    try {
      await withdraw(id);
      refresh();
      toast.success(t("Application withdrawn"), {
        description: t("{title} removed from your requests.", { title }),
      });
    } catch (err) {
      toast.error(t("Could not withdraw application"), {
        description: isUserFacingError(err) ? err.message : undefined,
      });
    }
  };

  const submitMoveRequest = async (
    payload: Parameters<typeof create>[0],
    successMsg: string,
    errMsg: string,
  ) => {
    try {
      await create(payload);
      toast.success(successMsg, { description: t("Your property manager will review it.") });
      refetch();
      return true;
    } catch (err) {
      toast.error(errMsg, {
        description: isUserFacingError(err) ? err.message : undefined,
      });
      return false;
    }
  };

  const requestMoveOut = async () => {
    const moveOutPropertyId = occupiedUnit?.propertyId || propertyId;
    if (!moveOutPropertyId) {
      toast.error(t("You have no tenancy on record."));
      return;
    }
    const ok = await submitMoveRequest(
      {
        type: "move-out",
        propertyId: moveOutPropertyId,
        unitId: occupiedUnit?._id,
        requestedDate: moveOutDate ? new Date(`${moveOutDate}T00:00:00Z`).toISOString() : undefined,
        note: moveOutNote.trim() || undefined,
      },
      "Move-out request submitted",
      "Could not submit move-out request",
    );
    if (ok) {
      setMoveOutNote("");
      setMoveOutDate("");
    }
  };

  const requestMoveIn = async () => {
    if (!propertyId) {
      toast.error(t("You have no tenancy on record."));
      return;
    }
    if (!moveInUnitId) {
      toast.error(t("Choose a unit to move into."));
      return;
    }
    const selectedUnit = units.find((u) => u._id === moveInUnitId);
    const moveInPropertyId = selectedUnit?.propertyId || propertyId;
    if (!moveInPropertyId) {
      toast.error(t("You have no tenancy on record."));
      return;
    }
    const ok = await submitMoveRequest(
      {
        type: "move-in",
        propertyId: moveInPropertyId,
        unitId: moveInUnitId,
        note: moveInNote.trim() || undefined,
      },
      "Move-in request submitted",
      "Could not submit move-in request",
    );
    if (ok) {
      setMoveInUnitId("");
      setMoveInNote("");
    }
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-3 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard label="Total requests" value={rows.length} icon={FileText} />
        <StatCard label="Pending review" value={pendingCount} icon={Clock} />
        <StatCard label="Approved" value={approvedCount} icon={CheckCircle2} />
      </div>

      {/* Move requests need a home with us; without one, say so once instead of
          showing two buttons that can't be used. */}
      {!propertyId ? (
        <div className="mt-8 rounded-2xl border border-dashed border-border bg-card/50 p-6 text-center">
          <p className="font-display text-lg">
            <T>{"Move requests open once you have a home"}</T>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            <T>
              {
                "Apply for a home; when you've moved in, you can ask to move units or move out here."
              }
            </T>
          </p>
        </div>
      ) : (
        <div className="mt-8 grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3 className="font-display text-lg">
                  <T>{"Request a move-out"}</T>
                </h3>
                <p className="text-sm text-muted-foreground">
                  {occupiedUnit
                    ? `You are currently in unit ${occupiedUnit.name} (${occupiedUnit.blockName}).`
                    : propertyId
                      ? "We could not auto-detect your unit; submit anyway and your manager will confirm."
                      : "You have no tenancy on record."}
                </p>
              </div>
              <Button
                className="w-full shrink-0 rounded-full sm:w-auto"
                disabled={createPending || !propertyId || hasPendingMoveOut || !moveOutDate}
                onClick={requestMoveOut}
              >
                <LogOut className="mr-2 h-4 w-4" /> <T>{"Request move-out"}</T>
              </Button>
            </div>
            {propertyId && !hasPendingMoveOut && (
              <div className="mt-3 space-y-2">
                {/* At least the property's notice (decision DEP-4). */}
                <Label htmlFor="move-out-date">{t("Move-out date")}</Label>
                <Input
                  id="move-out-date"
                  type="date"
                  min={earliestMoveOut}
                  value={moveOutDate}
                  onChange={(e) => setMoveOutDate(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  {t(
                    "This property asks for {days} days' notice. To leave sooner, talk to your property manager.",
                    {
                      days: String(noticeDays),
                    },
                  )}
                </p>
                <Textarea
                  rows={2}
                  placeholder={t("Optional note…")}
                  value={moveOutNote}
                  onChange={(e) => setMoveOutNote(e.target.value)}
                />
              </div>
            )}
            {hasPendingMoveOut && (
              <p className="mt-3 text-xs text-muted-foreground">
                <T>{"You already have a pending move-out request."}</T>
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3 className="font-display text-lg">
                  <T>{"Request a move-in"}</T>
                </h3>
                <p className="text-sm text-muted-foreground">
                  {availableUnits.length > 0
                    ? `${availableUnits.length} unit(s) available at your property.`
                    : propertyId
                      ? "No vacant units available at your property right now."
                      : "You have no tenancy on record."}
                </p>
              </div>
              <Button
                className="w-full shrink-0 rounded-full sm:w-auto"
                disabled={
                  createPending || !propertyId || hasPendingMoveIn || availableUnits.length === 0
                }
                onClick={requestMoveIn}
              >
                <LogIn className="mr-2 h-4 w-4" /> <T>{"Request move-in"}</T>
              </Button>
            </div>
            {propertyId && !hasPendingMoveIn && availableUnits.length > 0 && (
              <div className="mt-3 space-y-2">
                <Select value={moveInUnitId} onValueChange={setMoveInUnitId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("Choose a unit")} />
                  </SelectTrigger>
                  <SelectContent>
                    {availableUnits.map((u) => (
                      <SelectItem key={u._id} value={u._id}>
                        {u.name} ({u.blockName})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Textarea
                  rows={2}
                  placeholder={t("Optional note…")}
                  value={moveInNote}
                  onChange={(e) => setMoveInNote(e.target.value)}
                />
              </div>
            )}
            {hasPendingMoveIn && (
              <p className="mt-3 text-xs text-muted-foreground">
                <T>{"You already have a pending move-in request."}</T>
              </p>
            )}
          </div>
        </div>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList className="h-auto flex-wrap">
            <TabsTrigger value="all">
              <T>{"All"}</T>
            </TabsTrigger>
            <TabsTrigger value="pending">
              <T>{"Pending"}</T>
            </TabsTrigger>
            <TabsTrigger value="approved">
              <T>{"Approved"}</T>
            </TabsTrigger>
            <TabsTrigger value="rejected">
              <T>{"Rejected"}</T>
            </TabsTrigger>
            <TabsTrigger value="cancelled">
              <T>{"Cancelled"}</T>
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={t("Search your requests…")}
            className="w-full sm:w-56"
          />
          <Button asChild className="rounded-full">
            <Link href="/properties">
              <Plus className="h-4 w-4" />
              <T>{"Apply for a home"}</T>
            </Link>
          </Button>
        </div>
      </div>

      <div className="mt-6 overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <T>{"Request"}</T>
              </TableHead>
              <TableHead>
                <T>{"Detail"}</T>
              </TableHead>
              <TableHead>
                <T>{"Submitted"}</T>
              </TableHead>
              <TableHead>
                <T>{"Status"}</T>
              </TableHead>
              <TableHead>
                <T>{"Note"}</T>
              </TableHead>
              <TableHead className="text-right">
                <T>{"Action"}</T>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  <T>{"Loading your requests…"}</T>
                </TableCell>
              </TableRow>
            ) : visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  <FileText className="mx-auto mb-2 h-6 w-6 opacity-50" />
                  <T>
                    {rows.length === 0
                      ? "You have not asked your manager for anything yet."
                      : "Nothing matches this view."}
                  </T>
                </TableCell>
              </TableRow>
            ) : (
              visible.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium capitalize">
                    <TitleCell className="capitalize" href={row.href || undefined}>
                      <T>{row.kind === "application" ? "Application" : row.kind}</T>
                    </TitleCell>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {row.href ? (
                      <Link href={row.href} className="hover:underline">
                        {row.detail}
                      </Link>
                    ) : (
                      row.detail
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {row.submittedAt ? formatDate(row.submittedAt) : "—"}
                  </TableCell>
                  <TableCell>
                    <Badge
                      className={`${statusClass[row.status]} gap-1 capitalize hover:opacity-100`}
                    >
                      {statusIcon[row.status]}
                      <T>{row.status ?? ""}</T>
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-xs truncate text-muted-foreground">
                    {row.note || "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    {row.withdraw ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="rounded-full text-muted-foreground"
                        disabled={withdrawPending}
                        onClick={() =>
                          row.withdraw && handleWithdraw(row.withdraw.id, row.withdraw.title)
                        }
                      >
                        <T>{"Withdraw"}</T>
                      </Button>
                    ) : row.status !== "pending" && row.decidedAt ? (
                      <span className="block text-xs text-muted-foreground">
                        <T>{"Decided"}</T> {formatDate(row.decidedAt)}
                        {row.decisionNote ? (
                          <span className="mt-0.5 block max-w-xs truncate">{row.decisionNote}</span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {row.kind === "application" ? "" : row.decisionNote || "—"}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
