"use client";

import { ExternalLink, Home, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { T } from "@/components/i18n/T";
import { AdminFindings } from "@/components/listing-check/CheckFindings";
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
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import type { CheckReason } from "@/lib/listing-check/rules";
import { isUserFacingError } from "@/lib/public-error";
import type { OwnerSaleListing } from "@/lib/sales";
import { SaleCommissionsPanel } from "./SaleCommissionsPanel";
import { saleFetch } from "./sale-ui";

type ReviewRow = OwnerSaleListing & {
  owner: { name: string; email: string; phone: string };
  property: { title: string; location: string };
  allReasons: CheckReason[];
  matches: { subject: string; id: string; title: string; place: string; why: string }[];
};

type Decision = "approve" | "reject" | "take_down";

/**
 * System admin: owners' homes for sale the automatic check sent to a person
 * (approve, or reject with a reason the owner sees), live ones for spot checks
 * (take down with a reason), and disputed sale commissions.
 */
export function SystemSalesReview() {
  const t = useT();
  const [tab, setTab] = useState("review");
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [liveRows, setLiveRows] = useState<ReviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [deciding, setDeciding] = useState<{
    row: ReviewRow;
    decision: Decision;
  } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [waiting, live] = await Promise.all([
        saleFetch<{ data: ReviewRow[] }>("/api/v1/sale-listings/review?status=submitted"),
        saleFetch<{ data: ReviewRow[] }>("/api/v1/sale-listings/review?status=approved"),
      ]);
      setRows(waiting.data ?? []);
      setLiveRows(live.data ?? []);
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not load homes for sale"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async () => {
    if (!deciding) return;
    setBusy(true);
    try {
      await saleFetch(`/api/v1/sale-listings/${deciding.row._id}/review`, {
        method: "POST",
        body: { decision: deciding.decision, note: note.trim() },
      });
      toast.success(
        t(
          deciding.decision === "approve"
            ? "Approved — now on the Marketplace"
            : deciding.decision === "take_down"
              ? "Taken off the Marketplace"
              : "Not approved",
        ),
      );
      setDeciding(null);
      await load();
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not save the decision"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4" aria-labelledby="sales-review-heading">
      <h2 id="sales-review-heading" className="font-display text-xl font-semibold">
        <T>{"Owners' homes for sale"}</T>
      </h2>
      <Tabs value={tab} onValueChange={setTab}>
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <TabsList className="w-max">
            <TabsTrigger value="review">
              <T>{"To review"}</T>
              {rows.length > 0 ? <span className="ml-1.5 text-xs">({rows.length})</span> : null}
            </TabsTrigger>
            <TabsTrigger value="live">
              <T>{"Live"}</T>
              {liveRows.length > 0 ? (
                <span className="ml-1.5 text-xs">({liveRows.length})</span>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="disputes">
              <T>{"Commission disputes"}</T>
            </TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="review" className="mt-4 space-y-3">
          {loading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> <T>{"Loading…"}</T>
            </p>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={Home}
              title={t("Nothing to review")}
              description={t("Homes for sale the automatic check sends to a person appear here.")}
            />
          ) : (
            rows.map((r) => (
              <article
                key={r._id}
                className="rounded-2xl border border-border bg-card p-4 shadow-soft"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words font-semibold">{r.title}</p>
                    <p className="break-words text-sm text-muted-foreground">
                      {r.property.title} · {r.property.location}
                    </p>
                    <p className="break-words text-sm">
                      {t("Owner: {name}", { name: r.owner.name || "—" })}
                      {r.owner.phone ? ` · ${r.owner.phone}` : ""}
                      {r.owner.email ? ` · ${r.owner.email}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="outline">{t(r.unitId ? "One unit" : "Whole property")}</Badge>
                  </div>
                </div>
                <p className="mt-2 text-lg font-semibold">{formatMoney(r.price, r.currency)}</p>
                <p className="text-sm text-muted-foreground">
                  {r.area}, {r.county}
                  {r.submittedAt
                    ? ` · ${t("Sent {date}", { date: formatDate(r.submittedAt) })}`
                    : ""}
                </p>
                {r.photos.length > 0 ? (
                  <ul className="mt-3 flex gap-2 overflow-x-auto pb-1">
                    {r.photos.map((p) => (
                      <li
                        key={p.url}
                        className="h-20 w-28 shrink-0 overflow-hidden rounded-lg border"
                      >
                        <a href={p.url} target="_blank" rel="noreferrer">
                          {/* biome-ignore lint/performance/noImgElement: uploaded listing photos */}
                          <img
                            src={p.url}
                            alt=""
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {r.description ? (
                  <p className="mt-2 line-clamp-4 whitespace-pre-wrap break-words text-sm">
                    {r.description}
                  </p>
                ) : null}
                <AdminFindings reasons={r.allReasons} matches={r.matches} />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      setNote("");
                      setDeciding({ row: r, decision: "approve" });
                    }}
                  >
                    <T>{"Approve"}</T>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setNote("");
                      setDeciding({ row: r, decision: "reject" });
                    }}
                  >
                    <T>{"Reject"}</T>
                  </Button>
                  <Button size="sm" variant="ghost" asChild>
                    <Link
                      href={`/dashboard/system-admin/portfolio/${r.propertyId}`}
                      target="_blank"
                      prefetch={false}
                    >
                      <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                      <T>{"Open property"}</T>
                    </Link>
                  </Button>
                </div>
              </article>
            ))
          )}
        </TabsContent>
        <TabsContent value="live" className="mt-4 space-y-3">
          {loading ? null : liveRows.length === 0 ? (
            <EmptyState
              icon={Home}
              title={t("Nothing live yet")}
              description={t("Homes for sale on the Marketplace appear here, newest first.")}
            />
          ) : (
            liveRows.map((r) => (
              <article
                key={r._id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft"
              >
                <div className="min-w-0">
                  <p className="break-words font-semibold">{r.title}</p>
                  <p className="break-words text-sm text-muted-foreground">
                    {formatMoney(r.price, r.currency)} · {r.area}, {r.county}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      r.autoApproved ? "Passed the automatic check" : "Approved by Custodian Homes",
                    )}
                    {r.approvedAt ? ` · ${formatDate(r.approvedAt)}` : ""}
                    {` · ${t("Owner: {name}", { name: r.owner.name || "—" })}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/marketplace/sale/${r._id}`} target="_blank" prefetch={false}>
                      <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                      <T>{"View"}</T>
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => {
                      setNote("");
                      setDeciding({ row: r, decision: "take_down" });
                    }}
                  >
                    <T>{"Take down"}</T>
                  </Button>
                </div>
              </article>
            ))
          )}
        </TabsContent>
        <TabsContent value="disputes" className="mt-4">
          {tab === "disputes" ? <SaleCommissionsPanel side="system-admin" onlyDisputed /> : null}
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(deciding)} onOpenChange={(o) => !o && setDeciding(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>
                {deciding?.decision === "approve"
                  ? "Approve this home for sale"
                  : deciding?.decision === "take_down"
                    ? "Take this home for sale down"
                    : "Reject this home for sale"}
              </T>
            </DialogTitle>
            <DialogDescription>{deciding?.row.title}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="sale-review-note">
              <T>
                {deciding?.decision === "approve"
                  ? "Note (optional)"
                  : "Reason (the owner sees it)"}
              </T>
            </Label>
            <Textarea
              id="sale-review-note"
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeciding(null)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button
              variant={deciding?.decision === "approve" ? "default" : "destructive"}
              disabled={busy || (deciding?.decision !== "approve" && note.trim().length === 0)}
              onClick={decide}
            >
              <T>
                {deciding?.decision === "approve"
                  ? "Approve"
                  : deciding?.decision === "take_down"
                    ? "Take down"
                    : "Reject"}
              </T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
