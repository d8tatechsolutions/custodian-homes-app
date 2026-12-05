"use client";

import { ExternalLink, Home, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { T } from "@/components/i18n/T";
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
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import type { CheckReason } from "@/lib/listing-check/rules";
import { isUserFacingError } from "@/lib/public-error";
import { AdminFindings } from "./CheckFindings";

interface PropertyRow {
  _id: string;
  title: string;
  location: string;
  description: string;
  images: string[];
  published: boolean;
  status: string;
  checkedAt: string | null;
  autoApproved: boolean;
  reasons: CheckReason[];
  matches: { subject: string; id: string; title: string; place: string; why: string }[];
  owner: { name: string; email: string; phone: string };
}

type Decision = "approve" | "reject" | "take_down";

async function load(status: "under_review" | "live"): Promise<PropertyRow[]> {
  const res = await fetch(`/api/v1/property-listings/review?status=${status}`);
  const body = (await res.json().catch(() => ({}))) as { data?: PropertyRow[]; error?: string };
  if (!res.ok) throw new Error(body.error || "Could not load properties");
  return body.data ?? [];
}

/**
 * System admin: properties on Find a Home. The automatic check publishes most
 * of them; those it sends to a person wait here (approve, or reject with a
 * reason the owner sees). Live ones can be taken down with a reason.
 */
export function SystemPropertyReview() {
  const t = useT();
  const [waiting, setWaiting] = useState<PropertyRow[]>([]);
  const [live, setLive] = useState<PropertyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [deciding, setDeciding] = useState<{ row: PropertyRow; decision: Decision } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([load("under_review"), load("live")]);
      setWaiting(a);
      setLive(b);
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not load properties"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const open = (row: PropertyRow, decision: Decision) => {
    setNote("");
    setDeciding({ row, decision });
  };

  const decide = async () => {
    if (!deciding) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/property-listings/${deciding.row._id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: deciding.decision, note: note.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || "Could not save the decision");
      toast.success(
        t(
          deciding.decision === "approve"
            ? "Approved — now on Find a Home"
            : deciding.decision === "take_down"
              ? "Taken off Find a Home"
              : "Not published",
        ),
      );
      setDeciding(null);
      await refresh();
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not save the decision"));
    } finally {
      setBusy(false);
    }
  };

  const loadingRow = (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" /> <T>{"Loading…"}</T>
    </p>
  );

  return (
    <section className="space-y-4" aria-labelledby="property-review-heading">
      <h2 id="property-review-heading" className="font-display text-xl font-semibold">
        <T>{"Find a Home properties"}</T>
      </h2>
      <Tabs defaultValue="review">
        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <TabsList className="w-max">
            <TabsTrigger value="review">
              <T>{"To review"}</T>
              {waiting.length > 0 ? (
                <span className="ml-1.5 text-xs">({waiting.length})</span>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="live">
              <T>{"On Find a Home"}</T>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="review" className="mt-4 space-y-3">
          {loading ? (
            loadingRow
          ) : waiting.length === 0 ? (
            <EmptyState
              icon={Home}
              title={t("Nothing to review")}
              description={t("Properties the automatic check sends to a person appear here.")}
            />
          ) : (
            waiting.map((r) => (
              <article
                key={r._id}
                className="rounded-2xl border border-border bg-card p-4 shadow-soft"
              >
                <p className="break-words font-semibold">{r.title}</p>
                <p className="break-words text-sm text-muted-foreground">{r.location}</p>
                <p className="break-words text-sm">
                  {t("Owner: {name}", { name: r.owner.name || "—" })}
                  {r.owner.phone ? ` · ${r.owner.phone}` : ""}
                  {r.owner.email ? ` · ${r.owner.email}` : ""}
                </p>
                {r.checkedAt ? (
                  <p className="text-xs text-muted-foreground">
                    {t("Checked {date}", { date: formatDate(r.checkedAt) })}
                  </p>
                ) : null}
                {r.images.length > 0 ? (
                  <ul className="mt-3 flex gap-2 overflow-x-auto pb-1">
                    {r.images.slice(0, 12).map((url) => (
                      <li
                        key={url}
                        className="h-20 w-28 shrink-0 overflow-hidden rounded-lg border"
                      >
                        <a href={url} target="_blank" rel="noreferrer">
                          {/* biome-ignore lint/performance/noImgElement: uploaded property photos */}
                          <img
                            src={url}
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
                <AdminFindings reasons={r.reasons} matches={r.matches} />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => open(r, "approve")}>
                    <T>{"Approve"}</T>
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => open(r, "reject")}>
                    <T>{"Reject"}</T>
                  </Button>
                  <Button size="sm" variant="ghost" asChild>
                    <Link
                      href={`/dashboard/system-admin/portfolio/${r._id}`}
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
          {loading ? (
            loadingRow
          ) : live.length === 0 ? (
            <EmptyState
              icon={Home}
              title={t("Nothing live yet")}
              description={t("Properties on Find a Home appear here, most recently checked first.")}
            />
          ) : (
            live.map((r) => (
              <article
                key={r._id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft"
              >
                <div className="min-w-0">
                  <p className="break-words font-semibold">{r.title}</p>
                  <p className="break-words text-sm text-muted-foreground">{r.location}</p>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      r.autoApproved
                        ? "Passed the automatic check"
                        : r.status === "approved"
                          ? "Approved by Custodian Homes"
                          : "Published before the automatic check",
                    )}
                    {` · ${t("Owner: {name}", { name: r.owner.name || "—" })}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/properties/${r._id}`} target="_blank" prefetch={false}>
                      <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                      <T>{"View"}</T>
                    </Link>
                  </Button>
                  <Button size="sm" variant="destructive" onClick={() => open(r, "take_down")}>
                    <T>{"Take down"}</T>
                  </Button>
                </div>
              </article>
            ))
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(deciding)} onOpenChange={(o) => !o && !busy && setDeciding(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>
                {deciding?.decision === "approve"
                  ? "Publish on Find a Home"
                  : deciding?.decision === "take_down"
                    ? "Take off Find a Home"
                    : "Do not publish"}
              </T>
            </DialogTitle>
            <DialogDescription>{deciding?.row.title}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="property-review-note">
              <T>
                {deciding?.decision === "approve"
                  ? "Note (optional)"
                  : "Reason (the owner sees it)"}
              </T>
            </Label>
            <Textarea
              id="property-review-note"
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setDeciding(null)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button
              variant={deciding?.decision === "approve" ? "default" : "destructive"}
              disabled={busy || (deciding?.decision !== "approve" && note.trim().length === 0)}
              onClick={decide}
            >
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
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
