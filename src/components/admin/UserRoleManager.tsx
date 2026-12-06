"use client";

import { Power, ShieldCheck, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { useAuth } from "@/hooks/use-auth";
import { type UserRow, useUserActivation, useUserRolePromotion, useUsers } from "@/hooks/use-users";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { roleLabel } from "@/lib/role-labels";
import { matchesQuery } from "@/lib/search";

const FILTER_ROLES: UserRow["role"][] = [
  "member",
  "tenant",
  "caretaker",
  "custodian",
  "admin",
  "broker",
  "system-admin",
];

/**
 * Roles assignable from the dashboard. `system-admin` is intentionally absent:
 * it is granted/revoked only through the audited CLI (scripts/grant-system-admin.ts).
 */
const ASSIGNABLE_ROLES: UserRow["role"][] = [
  "member",
  "tenant",
  "caretaker",
  "custodian",
  "admin",
  "broker",
];

export const UserRoleManager = ({ refreshKey = 0 }: { refreshKey?: number }) => {
  const t = useT();
  const { user: currentUser } = useAuth();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [activeFilter, setActiveFilter] = useState<string>("all");
  const [page, setPage] = useState(1);

  const filters = useMemo(
    () => ({
      role: roleFilter === "all" ? undefined : roleFilter,
      active: activeFilter === "all" ? undefined : activeFilter === "active",
      search: search || undefined,
      page,
      limit: 20,
    }),
    [roleFilter, activeFilter, search, page],
  );

  const { users, pagination, loading, error, refetch } = useUsers(filters);

  // Re-fetch when the parent signals a new user was created.
  useEffect(() => {
    if (refreshKey > 0) refetch();
  }, [refreshKey, refetch]);
  const { promoteUserRole, pending, pendingId } = useUserRolePromotion();
  const { setUserStatus, pending: statusPending, pendingId: statusPendingId } = useUserActivation();

  const [confirmTarget, setConfirmTarget] = useState<{
    user: UserRow;
    role: UserRow["role"];
  } | null>(null);
  const [confirmStatus, setConfirmStatus] = useState<{
    user: UserRow;
    isActive: boolean;
  } | null>(null);

  const visible = users.filter((u) =>
    matchesQuery(search, u.name, u.email, u.phone, u.role, u.userCode),
  );

  const requestChange = (u: UserRow, nextRole: UserRow["role"]) => {
    if (nextRole === u.role) return;
    setConfirmTarget({ user: u, role: nextRole });
  };

  const handleConfirm = async () => {
    if (!confirmTarget) return;
    const target = confirmTarget;
    try {
      await promoteUserRole(target.user.id, target.role);
      toast.success(
        t("{name}'s role updated to {role}", {
          name: target.user.name,
          role: t(roleLabel(target.role)),
        }),
      );
      setConfirmTarget(null);
      refetch();
    } catch (err) {
      toast.error(t("Could not update role"), {
        description: isUserFacingError(err) ? err.message : undefined,
      });
    }
  };

  const handleStatusConfirm = async () => {
    if (!confirmStatus) return;
    const target = confirmStatus;
    try {
      await setUserStatus(target.user.id, target.isActive);
      toast.success(
        target.isActive
          ? t("{name} can sign in again", { name: target.user.name })
          : t("{name} deactivated", { name: target.user.name }),
      );
      setConfirmStatus(null);
      refetch();
    } catch (err) {
      toast.error(t("Could not update account status"), {
        description: isUserFacingError(err) ? err.message : undefined,
      });
    }
  };

  const isDisabledMessage = !!error && /disabled|unavailable|not found|404|503/i.test(error);

  return (
    <div className="space-y-4">
      <div className="mb-2 grid gap-4 sm:max-w-xs">
        <StatCard
          label="Users"
          value={loading ? "…" : (pagination?.total ?? users.length)}
          icon={Users}
          hint="Platform accounts"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-lg">
            <T>{"Users & Roles"}</T>
          </h3>
          <p className="text-sm text-muted-foreground">
            <T>
              {
                "Change a user's role or suspend their account. System-admin accounts are managed via the audited CLI."
              }
            </T>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={roleFilter} onValueChange={setRoleFilter}>
            <SelectTrigger className="w-[160px]">
              <SelectValue placeholder={t("Role")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                <T>{"All roles"}</T>
              </SelectItem>
              {FILTER_ROLES.map((r) => (
                <SelectItem key={r} value={r}>
                  <T>{roleLabel(r)}</T>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={activeFilter} onValueChange={setActiveFilter}>
            <SelectTrigger className="w-[140px]">
              <SelectValue placeholder={t("Status")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                <T>{"All statuses"}</T>
              </SelectItem>
              <SelectItem value="active">
                <T>{"Active"}</T>
              </SelectItem>
              <SelectItem value="inactive">
                <T>{"Inactive"}</T>
              </SelectItem>
            </SelectContent>
          </Select>
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder={t("Search users…")}
            className="w-full sm:w-56"
          />
        </div>
      </div>

      {loading ? (
        <p className="text-muted-foreground">
          <T>{"Loading users…"}</T>
        </p>
      ) : error ? (
        <p className="text-destructive">{isDisabledMessage ? "Role management disabled" : error}</p>
      ) : users.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
          <Users className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
          <h3 className="font-display text-xl">
            <T>{"No users found"}</T>
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            <T>{"Adjust your filters to see more accounts."}</T>
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <T>{"Name"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Email"}</T>
                </TableHead>
                <TableHead className="whitespace-nowrap">
                  <T>{"User Code"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Role"}</T>
                </TableHead>
                <TableHead>
                  <T>{"Status"}</T>
                </TableHead>
                <TableHead className="text-right">
                  <T>{"Change role"}</T>
                </TableHead>
                <TableHead className="text-right">
                  <T>{"Account"}</T>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                    <T>{"No users match your search."}</T>
                  </TableCell>
                </TableRow>
              ) : (
                visible.map((u) => {
                  const isSelf = currentUser?.id === u.id;
                  const busy = pending && pendingId === u.id;
                  const statusBusy = statusPending && statusPendingId === u.id;
                  return (
                    <TableRow key={u.id}>
                      <TableCell className="min-w-[10rem] font-medium">
                        <div className="flex flex-wrap items-center gap-2">
                          {u.name || "—"}
                          {isSelf && (
                            <Badge variant="outline" className="text-[10px]">
                              <T>{"You"}</T>
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="min-w-[12rem] max-w-[16rem] break-all text-muted-foreground">
                        {u.email ?? "—"}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{u.userCode || "—"}</TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="whitespace-nowrap">
                          <T>{roleLabel(u.role)}</T>
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            u.isActive
                              ? "whitespace-nowrap border-success/40 bg-success/10 text-success"
                              : "whitespace-nowrap text-muted-foreground"
                          }
                        >
                          <T>{u.isActive ? "Active" : "Inactive"}</T>
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {u.role === "system-admin" ? (
                          <Badge variant="outline" className="text-[10px]">
                            <T>{"CLI-managed"}</T>
                          </Badge>
                        ) : (
                          <Select
                            value={u.role}
                            onValueChange={(v) => requestChange(u, v as UserRow["role"])}
                            disabled={isSelf || pending}
                          >
                            <SelectTrigger className="w-[150px]">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ASSIGNABLE_ROLES.map((r) => (
                                <SelectItem key={r} value={r}>
                                  <T>{roleLabel(r)}</T>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                        {busy && <ShieldCheck className="ml-2 inline h-4 w-4 animate-pulse" />}
                      </TableCell>
                      <TableCell className="text-right">
                        {u.role === "system-admin" ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <Button
                            variant={u.isActive ? "outline" : "secondary"}
                            size="sm"
                            className="rounded-full"
                            disabled={isSelf || pending || statusPending}
                            onClick={() => setConfirmStatus({ user: u, isActive: !u.isActive })}
                          >
                            <Power className="mr-1 h-3.5 w-3.5" />
                            <T>{u.isActive ? "Deactivate" : "Reactivate"}</T>
                            {statusBusy && (
                              <ShieldCheck className="ml-1 inline h-3.5 w-3.5 animate-pulse" />
                            )}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-border p-4 sm:px-6">
              <span className="text-sm text-muted-foreground">
                <T>{"Page"}</T> {pagination.page} <T>{"of"}</T> {pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  disabled={!pagination.hasPrevPage}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <T>{"Previous"}</T>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  disabled={!pagination.hasNextPage}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <T>{"Next"}</T>
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <AlertDialog
        open={!!confirmTarget}
        onOpenChange={(open) => {
          if (!pending && !open) setConfirmTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>{"Change user role?"}</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>
                {confirmTarget
                  ? `Change ${confirmTarget.user.name} from ${roleLabel(confirmTarget.user.role)} to ${roleLabel(confirmTarget.role)}?`
                  : ""}
              </T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>
              <T>{"Cancel"}</T>
            </AlertDialogCancel>
            <AlertDialogAction disabled={pending} onClick={handleConfirm}>
              <T>{"Confirm"}</T>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!confirmStatus}
        onOpenChange={(open) => {
          if (!statusPending && !open) setConfirmStatus(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>
                {confirmStatus?.isActive ? "Reactivate this account?" : "Deactivate this account?"}
              </T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmStatus
                ? confirmStatus.isActive
                  ? t(
                      "{name} will be able to sign in again. Their portfolio assignments are not restored — re-grant access explicitly.",
                      { name: confirmStatus.user.name },
                    )
                  : t(
                      "{name} will be signed out immediately and their portfolio assignments revoked. Access must be re-granted after reactivation.",
                      { name: confirmStatus.user.name },
                    )
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={statusPending}>
              <T>{"Cancel"}</T>
            </AlertDialogCancel>
            <AlertDialogAction disabled={statusPending} onClick={handleStatusConfirm}>
              <T>{confirmStatus?.isActive ? "Yes, reactivate" : "Yes, deactivate"}</T>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
