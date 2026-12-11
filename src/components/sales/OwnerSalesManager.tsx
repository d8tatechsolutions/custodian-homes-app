"use client";

import { ExternalLink, Home, Loader2, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { T } from "@/components/i18n/T";
import {
  CheckFindings,
  type CheckOutcome,
  toastCheckOutcome,
} from "@/components/listing-check/CheckFindings";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useOpenedOnce } from "@/hooks/use-opened-once";
import { formatMoney, inCurrency } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import type { OwnerSaleListing } from "@/lib/sales";
import { SaleCommissionsPanel } from "./SaleCommissionsPanel";
import { SaleEnquiriesPanel } from "./SaleEnquiriesPanel";
import { SaleListingDialog } from "./SaleListingDialog";
import { SaleRequestsPanel } from "./SaleRequestsPanel";
import { bpsLabel, commissionFor, SALE_STATUS_LABEL, SALE_STATUS_TONE, saleFetch } from "./sale-ui";

type Row = OwnerSaleListing & { propertyTitle: string; unitName: string; brokerName: string };
const TABS = new Set(["homes", "brokers", "enquiries", "commissions"]);

/**
 * The owner's homes for sale (client decisions 2026-12-02): list a property or
 * a unit, send it for review, answer brokers, see buyer enquiries, mark it
 * sold and settle the broker's commission (paid outside the platform).
 */
export function OwnerSalesManager() {
  const t = useT();
  const [tab, setTab] = useState("homes");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const dialogMounted = useOpenedOnce(dialogOpen);
  const [selling, setSelling] = useState<Row | null>(null);
  const [finalPrice, setFinalPrice] = useState("");
  const [viaBroker, setViaBroker] = useState(true);
  const [confirm, setConfirm] = useState<{ kind: "withdraw" | "end-broker"; row: Row } | null>(
    null,
  );
  const [busy, setBusy] = useState("");
  const [requestsKey, setRequestsKey] = useState(0);

  useEffect(() => {
    // Notification links open a tab with `?tab=`.
    const fromLink = new URLSearchParams(window.location.search).get("tab") ?? "";
    if (TABS.has(fromLink)) setTab(fromLink);
  }, []);

  const load = useCallback(async () => {
    try {
      const j = await saleFetch<{ data: Row[] }>("/api/v1/sale-listings");
      setRows(j.data ?? []);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (row: Row, url: string, method: string, done: string, body?: unknown) => {
    setBusy(row._id);
    try {
      await saleFetch(url, { method, body });
      toast.success(t(done));
      await load();
      return true;
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Something went wrong"));
      return false;
    } finally {
      setBusy("");
    }
  };

  /** Publish: the automatic check puts it live at once, or sends it to a person. */
  const publish = async (row: Row) => {
    setBusy(row._id);
    try {
      const j = await saleFetch<{ check?: CheckOutcome }>(
        `/api/v1/sale-listings/${row._id}/submit`,
        { method: "POST" },
      );
      toastCheckOutcome(j.check, t, "Live on the Marketplace");
      await load();
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Something went wrong"));
    } finally {
      setBusy("");
    }
  };

  const openSold = (row: Row) => {
    setFinalPrice(String(row.price));
    setViaBroker(Boolean(row.broker));
    setSelling(row);
  };
  const soldPrice = Number(finalPrice);

  return (
    <Tabs value={tab} onValueChange={setTab} className="w-full">
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <TabsList className="w-max">
          <TabsTrigger value="homes">
            <T>{"Homes"}</T>
          </TabsTrigger>
          <TabsTrigger value="brokers">
            <T>{"Broker requests"}</T>
          </TabsTrigger>
          <TabsTrigger value="enquiries">
            <T>{"Buyer enquiries"}</T>
          </TabsTrigger>
          <TabsTrigger value="commissions">
            <T>{"Commissions"}</T>
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="homes" className="mt-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-2xl text-sm text-muted-foreground">
            <T>
              {
                "Sell a whole property or one unit. When you publish, an automatic check looks at the listing. If all is well it goes on the Marketplace at once, for 60 days, and can be renewed; otherwise a person at Custodian Homes checks it first."
              }
            </T>
          </p>
          <Button
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="mr-2 h-4 w-4" />
            <T>{"List a home for sale"}</T>
          </Button>
        </div>

        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> <T>{"Loading…"}</T>
          </p>
        ) : failed ? (
          <div className="rounded-2xl border border-dashed border-border p-6 text-center">
            <p className="font-medium">
              <T>{"We couldn't load your homes for sale"}</T>
            </p>
            <Button variant="outline" className="mt-3" onClick={() => void load()}>
              <T>{"Try again"}</T>
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Home}
            title={t("No homes for sale yet")}
            description={t(
              "List a property or a unit you own. Buyers find it on the Marketplace and their enquiries come to you here.",
            )}
          />
        ) : (
          rows.map((r) => {
            const live = r.status === "approved";
            const closed = r.status === "sold" || r.status === "withdrawn";
            return (
              <article
                key={r._id}
                className="rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words font-semibold">{r.title}</p>
                    <p className="break-words text-sm text-muted-foreground">
                      {r.unitId
                        ? t("{unit} in {property}", { unit: r.unitName, property: r.propertyTitle })
                        : t("Whole property: {property}", { property: r.propertyTitle })}
                    </p>
                  </div>
                  <Badge
                    variant={SALE_STATUS_TONE[r.status] ?? "outline"}
                    className="whitespace-nowrap"
                  >
                    {t(SALE_STATUS_LABEL[r.status] ?? r.status)}
                  </Badge>
                </div>
                <p className="mt-2 text-lg font-semibold">{formatMoney(r.price, r.currency)}</p>
                <div className="mt-1 space-y-1 text-sm text-muted-foreground">
                  {live && r.expiresAt ? (
                    <p>{t("On the Marketplace until {date}", { date: formatDate(r.expiresAt) })}</p>
                  ) : null}
                  {r.status === "submitted" ? <CheckFindings reasons={r.check.reasons} /> : null}
                  {r.status === "rejected" && r.reviewNote ? (
                    <p className="break-words text-destructive">
                      {t("Not approved: {reason}", { reason: r.reviewNote })}
                    </p>
                  ) : null}
                  {r.broker ? (
                    <p>
                      {t("Broker: {name} · {rate} of the sale price", {
                        name: r.brokerName || t("A broker"),
                        rate: bpsLabel(r.broker.rateBps),
                      })}
                    </p>
                  ) : null}
                  {r.status === "sold" && r.sold ? (
                    <p>
                      {t("Sold for {price}", {
                        price: formatMoney(r.sold.finalPrice ?? 0, r.currency),
                      })}
                      {r.sold.viaBroker ? ` · ${t("buyer brought by the broker")}` : ""}
                    </p>
                  ) : null}
                  {(r.status === "draft" || r.status === "rejected") &&
                  r.submissionProblems.length > 0 ? (
                    <p>{r.submissionProblems.map((p) => t(p)).join(" · ")}</p>
                  ) : null}
                </div>
                {!closed ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {r.status === "draft" || r.status === "rejected" ? (
                      <Button
                        size="sm"
                        disabled={busy === r._id || r.submissionProblems.length > 0}
                        onClick={() => publish(r)}
                      >
                        {busy === r._id ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : null}
                        <T>{"Publish"}</T>
                      </Button>
                    ) : null}
                    {live ? (
                      <Button size="sm" variant="outline" asChild>
                        <Link href={`/marketplace/sale/${r._id}`} target="_blank" prefetch={false}>
                          <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                          <T>{"View"}</T>
                        </Link>
                      </Button>
                    ) : null}
                    {live || r.status === "expired" ? (
                      <>
                        <Button size="sm" onClick={() => openSold(r)}>
                          <T>{"Mark sold"}</T>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy === r._id}
                          onClick={() =>
                            run(
                              r,
                              `/api/v1/sale-listings/${r._id}/renew`,
                              "POST",
                              "Renewed for 60 days",
                            )
                          }
                        >
                          <T>{"Renew"}</T>
                        </Button>
                      </>
                    ) : null}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditing(r);
                        setDialogOpen(true);
                      }}
                    >
                      <T>{"Edit"}</T>
                    </Button>
                    {r.broker ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirm({ kind: "end-broker", row: r })}
                      >
                        <T>{"End broker"}</T>
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => setConfirm({ kind: "withdraw", row: r })}
                    >
                      <T>{r.status === "draft" && !r.broker ? "Delete" : "Take off the market"}</T>
                    </Button>
                  </div>
                ) : null}
              </article>
            );
          })
        )}
      </TabsContent>

      <TabsContent value="brokers" className="mt-6">
        <SaleRequestsPanel side="owner" reloadKey={requestsKey} onChanged={() => void load()} />
      </TabsContent>
      <TabsContent value="enquiries" className="mt-6">
        {tab === "enquiries" ? <SaleEnquiriesPanel side="owner" /> : null}
      </TabsContent>
      <TabsContent value="commissions" className="mt-6">
        {tab === "commissions" ? <SaleCommissionsPanel side="owner" /> : null}
      </TabsContent>

      {dialogMounted ? (
        <SaleListingDialog
          open={dialogOpen}
          editing={editing}
          onClose={() => setDialogOpen(false)}
          onSaved={() => {
            setDialogOpen(false);
            void load();
          }}
        />
      ) : null}

      <Dialog open={Boolean(selling)} onOpenChange={(o) => !o && setSelling(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Mark as sold"}</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                {
                  "The sale itself happens outside Custodian Homes. This takes the home off the Marketplace; your tenants, leases and rent carry on as before."
                }
              </T>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="sale-final-price">
                {inCurrency(t("Final sale price (KES)"), selling?.currency)}
              </Label>
              <Input
                id="sale-final-price"
                type="number"
                inputMode="numeric"
                min={1}
                value={finalPrice}
                onChange={(e) => setFinalPrice(e.target.value)}
              />
            </div>
            {selling?.broker ? (
              <div className="space-y-2 rounded-xl border border-border p-3">
                <div className="flex items-start justify-between gap-3">
                  <Label htmlFor="sale-via-broker" className="font-normal">
                    {t("{name} brought the buyer", { name: selling.brokerName || t("The broker") })}
                  </Label>
                  <Switch id="sale-via-broker" checked={viaBroker} onCheckedChange={setViaBroker} />
                </div>
                {viaBroker && soldPrice >= 1 ? (
                  <p className="text-sm text-muted-foreground">
                    {t(
                      "Commission owed to the broker: {amount} ({rate} of the final price). You pay them directly and mark it paid here.",
                      {
                        amount: formatMoney(
                          commissionFor(soldPrice, selling.broker.rateBps, selling.currency),
                          selling.currency,
                        ),
                        rate: bpsLabel(selling.broker.rateBps),
                      },
                    )}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setSelling(null)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button
              disabled={!selling || busy === selling._id || !(soldPrice >= 1)}
              onClick={async () => {
                if (!selling) return;
                const ok = await run(
                  selling,
                  `/api/v1/sale-listings/${selling._id}/sold`,
                  "POST",
                  "Marked as sold",
                  {
                    finalPrice: Math.round(soldPrice),
                    viaBroker: Boolean(selling.broker) && viaBroker,
                  },
                );
                if (ok) {
                  setSelling(null);
                  if (selling.broker && viaBroker) setTab("commissions");
                }
              }}
            >
              <T>{"Mark as sold"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>
                {confirm?.kind === "end-broker"
                  ? "End the broker's role?"
                  : "Take this home off the market?"}
              </T>
            </DialogTitle>
            <DialogDescription>
              <T>
                {confirm?.kind === "end-broker"
                  ? "Their share link stops crediting them. Buyers they already sent stay marked as theirs. Another broker can then ask."
                  : "It leaves the Marketplace for good and open broker requests are closed. You can list the home again later."}
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirm(null)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button
              variant="destructive"
              disabled={!confirm || busy === confirm.row._id}
              onClick={async () => {
                if (!confirm) return;
                const ok =
                  confirm.kind === "end-broker"
                    ? await run(
                        confirm.row,
                        `/api/v1/sale-listings/${confirm.row._id}/broker`,
                        "DELETE",
                        "Broker ended",
                      )
                    : await run(
                        confirm.row,
                        `/api/v1/sale-listings/${confirm.row._id}`,
                        "DELETE",
                        confirm.row.status === "draft" && !confirm.row.broker
                          ? "Draft deleted"
                          : "Taken off the market",
                      );
                if (ok) {
                  setConfirm(null);
                  setRequestsKey((k) => k + 1);
                }
              }}
            >
              <T>{confirm?.kind === "end-broker" ? "End broker" : "Confirm"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}
