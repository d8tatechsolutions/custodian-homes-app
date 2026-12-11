"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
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
import { useAuth } from "@/hooks/use-auth";
import { formatMoney, formatTotals, sumByCurrency } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface Accrual {
  _id: string;
  currency?: string;
  brokerUserId: string;
  invoiceId: string;
  kind: string;
  grossMinor: number;
  taxMinor: number;
  netMinor: number;
  status: string;
  eligibilityAt?: string;
  ownerPaidReference?: string;
  brokerConfirmedAt?: string | null;
  autoClawback?: boolean;
}

interface Payout {
  _id: string;
  currency?: string;
  batchCode: string;
  brokerUserId: string;
  netMinor: number;
  status: string;
  createdAt?: string;
}

function money(minor: number, currency?: string) {
  return formatMoney((minor || 0) / 100, currency);
}

export function CommissionManager({ canManagePayouts = true }: { canManagePayouts?: boolean }) {
  const t = useT();
  const { user } = useAuth();
  const [accruals, setAccruals] = useState<Accrual[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const accrualRes = await fetch("/api/v1/commissions?limit=100");
      if (accrualRes.ok) {
        const data = await accrualRes.json();
        setAccruals(data.data || []);
      }
      if (canManagePayouts) {
        const payoutRes = await fetch("/api/v1/admin/commission-payouts?limit=100");
        if (payoutRes.ok) {
          const data = await payoutRes.json();
          setPayouts(data.data || []);
        }
      } else {
        setPayouts([]);
      }
    } catch {
      toast.error(t("Failed to load commissions"));
    } finally {
      setLoading(false);
    }
  }, [canManagePayouts, t]);

  useEffect(() => {
    load();
  }, [load]);

  const approvedByBroker = useMemo(() => {
    const groups = new Map<string, Accrual[]>();
    for (const accrual of accruals) {
      if (accrual.status !== "approved") continue;
      const list = groups.get(accrual.brokerUserId) ?? [];
      list.push(accrual);
      groups.set(accrual.brokerUserId, list);
    }
    return [...groups.entries()];
  }, [accruals]);

  const runAction = async (key: string, url: string, body?: unknown, success?: string) => {
    try {
      setBusyId(key);
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Action failed");
      toast.success(t(success ?? "Done"));
      await load();
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Action failed"));
    } finally {
      setBusyId(null);
    }
  };

  const approve = (id: string) =>
    runAction(id, `/api/v1/commissions/${id}/approve`, {}, "Commission approved");

  // BRK-3: paid outside the platform; the broker then confirms it arrived.
  const markPaid = (id: string) => {
    const reference = window.prompt(t("Payment reference (M-Pesa code or bank reference)?"));
    if (!reference?.trim()) return;
    void runAction(
      id,
      `/api/v1/commissions/${id}/settle`,
      { action: "mark-paid", method: "M-Pesa", reference: reference.trim() },
      "Marked paid. The broker will confirm.",
    );
  };
  // BRK-1 override: undo an automatic claw-back (system administrator).
  const restore = (id: string) =>
    runAction(id, `/api/v1/commissions/${id}/settle`, { action: "restore" }, "Commission restored");

  const clawback = (id: string) => {
    const reason = window.prompt("Reason for clawback?");
    if (!reason) return;
    void runAction(id, `/api/v1/commissions/${id}/clawback`, { reason }, "Commission clawed back");
  };

  const createPayout = (brokerUserId: string, ids: string[]) =>
    runAction(
      brokerUserId,
      "/api/v1/admin/commission-payouts",
      { brokerUserId, accrualIds: ids },
      "Payout batch created",
    );

  const pay = (id: string) =>
    runAction(id, `/api/v1/admin/commission-payouts/${id}/pay`, {}, "Payout executed");

  const fail = (id: string) => {
    const reason = window.prompt("Reason for payout failure?");
    if (!reason) return;
    void runAction(
      id,
      `/api/v1/admin/commission-payouts/${id}/fail`,
      { reason },
      "Payout marked failed",
    );
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card">
        <div className="border-b border-border p-4">
          <h3 className="font-semibold">
            <T>{"Commission Accruals"}</T>
          </h3>
          <p className="text-xs text-muted-foreground">
            <T>
              {
                "Shadow accruals from collected rent. Approve eligible rows before batching payouts."
              }
            </T>
          </p>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            <T>{"Loading..."}</T>
          </div>
        ) : accruals.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            <T>{"No commission accruals yet."}</T>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <T>{"Broker"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Invoice"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Kind"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Gross"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Tax"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Net"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Status"}</T>
                  </TableHead>
                  <TableHead className="text-right">
                    <T>{"Action"}</T>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {accruals.map((accrual) => (
                  <TableRow key={accrual._id}>
                    <TableCell className="font-mono text-xs">{accrual.brokerUserId}</TableCell>
                    <TableCell className="font-mono text-xs">{accrual.invoiceId}</TableCell>
                    <TableCell className="capitalize">
                      {String(accrual.kind).replace(/_/g, " ")}
                    </TableCell>
                    <TableCell>{money(accrual.grossMinor, accrual.currency)}</TableCell>
                    <TableCell>{money(accrual.taxMinor, accrual.currency)}</TableCell>
                    <TableCell className="font-medium">
                      {money(accrual.netMinor, accrual.currency)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          accrual.status === "reversed" || accrual.status === "disputed"
                            ? "destructive"
                            : accrual.status === "paid"
                              ? "default"
                              : "outline"
                        }
                        className="capitalize"
                      >
                        <T>{accrual.status ?? ""}</T>
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {accrual.status === "eligible" && (
                        <Button
                          size="sm"
                          disabled={busyId === accrual._id}
                          onClick={() => approve(accrual._id)}
                        >
                          <T>{"Approve"}</T>
                        </Button>
                      )}
                      {(accrual.status === "eligible" || accrual.status === "approved") &&
                        accrual.kind !== "clawback" &&
                        (user?.role === "admin" || user?.role === "system-admin") && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="ml-2"
                            disabled={busyId === accrual._id}
                            onClick={() => markPaid(accrual._id)}
                          >
                            <T>{"Mark paid"}</T>
                          </Button>
                        )}
                      {accrual.status === "paid" && accrual.ownerPaidReference ? (
                        <span className="ml-2 text-xs text-muted-foreground">
                          {accrual.ownerPaidReference} ·{" "}
                          <T>
                            {accrual.brokerConfirmedAt
                              ? "Broker confirmed"
                              : "Waiting for the broker"}
                          </T>
                        </span>
                      ) : null}
                      {accrual.autoClawback && user?.role === "system-admin" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="ml-2"
                          disabled={busyId === accrual._id}
                          onClick={() => restore(accrual._id)}
                        >
                          <T>{"Restore"}</T>
                        </Button>
                      )}
                      {accrual.status !== "reversed" &&
                        accrual.status !== "paid" &&
                        user?.role !== "admin" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="ml-2"
                            disabled={busyId === accrual._id}
                            onClick={() => clawback(accrual._id)}
                          >
                            <T>{"Clawback"}</T>
                          </Button>
                        )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {!canManagePayouts && (
        <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
          <T>{"Payouts are managed by system-admin."}</T>
        </div>
      )}

      {canManagePayouts && (
        <div className="rounded-xl border border-border bg-card">
          <div className="border-b border-border p-4">
            <h3 className="font-semibold">
              <T>{"Ready to Batch"}</T>
            </h3>
            <p className="text-xs text-muted-foreground">
              <T>
                {
                  "Approved accruals grouped by broker. Payout execution stays blocked until COMMISSION_PAYOUTS_ENABLED=true."
                }
              </T>
            </p>
          </div>
          {approvedByBroker.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              <T>{"No approved accruals waiting for payout."}</T>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {approvedByBroker.map(([brokerUserId, rows]) => {
                // Each currency apart; a payout converts them to KES on the day.
                const total = formatTotals(
                  sumByCurrency(
                    rows,
                    (row) => (row.netMinor || 0) / 100,
                    (row) => row.currency,
                  ),
                );
                return (
                  <div
                    key={brokerUserId}
                    className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="font-mono text-xs">{brokerUserId}</p>
                      <p className="text-sm text-muted-foreground">
                        {rows.length} <T>{"accrual"}</T>
                        {rows.length === 1 ? "" : "s"} • {total}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      disabled={busyId === brokerUserId}
                      onClick={() =>
                        createPayout(
                          brokerUserId,
                          rows.map((row) => row._id),
                        )
                      }
                    >
                      <T>{"Create Payout Batch"}</T>
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {canManagePayouts && (
        <div className="rounded-xl border border-border bg-card">
          <div className="border-b border-border p-4">
            <h3 className="font-semibold">
              <T>{"Payout Batches"}</T>
            </h3>
            <p className="text-xs text-muted-foreground">
              <T>{"Execute only after finance sign-off. Failures restore accruals for retry."}</T>
            </p>
          </div>
          {payouts.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              <T>{"No payouts yet."}</T>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      <T>{"Batch"}</T>
                    </TableHead>
                    <TableHead>
                      <T>{"Broker"}</T>
                    </TableHead>
                    <TableHead>
                      <T>{"Net"}</T>
                    </TableHead>
                    <TableHead>
                      <T>{"Status"}</T>
                    </TableHead>
                    <TableHead className="text-right">
                      <T>{"Action"}</T>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payouts.map((payout) => (
                    <TableRow key={payout._id}>
                      <TableCell className="font-mono text-xs">{payout.batchCode}</TableCell>
                      <TableCell className="font-mono text-xs">{payout.brokerUserId}</TableCell>
                      <TableCell>{money(payout.netMinor, payout.currency)}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            payout.status === "failed"
                              ? "destructive"
                              : payout.status === "paid"
                                ? "default"
                                : "outline"
                          }
                          className="capitalize"
                        >
                          <T>{payout.status ?? ""}</T>
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {payout.status === "approved" && (
                          <>
                            <Button
                              size="sm"
                              disabled={busyId === payout._id}
                              onClick={() => pay(payout._id)}
                            >
                              <T>{"Pay"}</T>
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="ml-2"
                              disabled={busyId === payout._id}
                              onClick={() => fail(payout._id)}
                            >
                              <T>{"Fail"}</T>
                            </Button>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
