"use client";

import { AlertTriangle, CheckCircle2, Clock, Plus, Wrench } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import { ComplaintPhotos, ComplaintPhotosField } from "@/components/tenant/ComplaintPhotos";
import { ComplaintWorkProgress } from "@/components/tenant/ComplaintWorkProgress";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useComplaintMutations, useComplaints } from "@/hooks/use-complaints";
import { useReleaseFlags } from "@/hooks/use-fx";
import { useComplaintProgress } from "@/hooks/use-maintenance";
import type { ComplaintCategory, ComplaintPriority, ComplaintStatus } from "@/lib/domain-enums";
import { relativeTime } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { matchesQuery } from "@/lib/search";

const statusClass: Record<ComplaintStatus, string> = {
  open: "bg-warning/15 text-warning",
  "in-progress": "bg-primary/15 text-primary",
  resolved: "bg-success/15 text-success",
};

const priorityClass: Record<ComplaintPriority, string> = {
  low: "bg-muted text-muted-foreground",
  medium: "bg-warning/15 text-warning",
  high: "bg-destructive/15 text-destructive",
};

const categories: ComplaintCategory[] = [
  "Maintenance",
  "Noise",
  "Billing",
  "Security",
  "Neighbours",
  "Other",
];

type Filter = "all" | ComplaintStatus;

const COMPLAINT_FILTER_LABELS = {
  all: "All",
  open: "Open",
  "in-progress": "In progress",
  resolved: "Resolved",
} as const;

/** Tenant complaints body — rendered on My Home. */
export function TenantComplaintsPanel() {
  const t = useT();
  const { items, refetch } = useComplaints();
  const { flags } = useReleaseFlags();
  const { progress, refetch: refetchProgress } = useComplaintProgress(flags.tasksV2);
  const { createComplaint, pending } = useComplaintMutations();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState<ComplaintCategory>("Maintenance");
  const [priority, setPriority] = useState<ComplaintPriority>("medium");
  const [message, setMessage] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);

  const openCount = items.filter((c) => c.status === "open").length;
  const progressCount = items.filter((c) => c.status === "in-progress").length;
  const resolvedCount = items.filter((c) => c.status === "resolved").length;
  const visible = (filter === "all" ? items : items.filter((c) => c.status === filter)).filter(
    (c) =>
      matchesQuery(
        query,
        c.subject,
        c.category,
        c.property,
        c.unitName,
        c.message,
        c.status,
        c.priority,
      ),
  );

  // Single-property tenants pin their property server-side; the page only
  // hints the property when the loaded complaints resolve to exactly one.
  const knownPropertyIds = [...new Set(items.map((c) => c.propertyId).filter(Boolean))];
  const propertyId = knownPropertyIds.length === 1 ? knownPropertyIds[0] : undefined;

  const submit = async () => {
    if (!subject.trim()) {
      toast.error(t("Subject is required"));
      return;
    }
    try {
      await createComplaint({
        subject: subject.trim(),
        category,
        priority,
        message: message.trim() || "—",
        propertyId,
        photos,
      });
      toast.success(t("Complaint logged"), {
        description: t("The caretaker has been notified and will follow up."),
      });
      setSubject("");
      setMessage("");
      setPhotos([]);
      setOpen(false);
      void refetch();
    } catch (err) {
      toast.error(isUserFacingError(err) ? err.message : t("Failed to submit complaint"));
    }
  };

  const counts: Record<Filter, number> = {
    all: items.length,
    open: openCount,
    "in-progress": progressCount,
    resolved: resolvedCount,
  };

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-3 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard label="Open" value={openCount} icon={AlertTriangle} />
        <StatCard label="In progress" value={progressCount} icon={Clock} />
        <StatCard label="Resolved" value={resolvedCount} icon={CheckCircle2} />
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList className="h-auto flex-wrap">
            {(["all", "open", "in-progress", "resolved"] as const).map((f) => (
              <TabsTrigger key={f} value={f}>
                <T>{COMPLAINT_FILTER_LABELS[f] ?? ""}</T>
                <span className="ml-1.5 text-xs text-muted-foreground">{counts[f]}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={t("Search complaints…")}
            className="w-full sm:w-56"
          />
          <Button className="rounded-full" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            <T>{"Log a complaint"}</T>
          </Button>
        </div>
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {visible.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center md:col-span-2">
            <AlertTriangle className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 font-display text-xl">
              <T>{"No complaints here"}</T>
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              <T>{"Nothing in this view. Log a complaint and it will show up here."}</T>
            </p>
          </div>
        ) : (
          visible.map((c) => (
            <div key={c._id} className="rounded-2xl border border-border bg-card p-5 shadow-soft">
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Wrench className="h-5 w-5" />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge className={`${statusClass[c.status]} hover:opacity-100`}>
                    <T>{COMPLAINT_FILTER_LABELS[c.status] ?? ""}</T>
                  </Badge>
                  <Badge variant="outline" className={`capitalize ${priorityClass[c.priority]}`}>
                    <T>{c.priority ?? ""}</T>
                  </Badge>
                </div>
              </div>
              <h3 className="mt-3 font-display text-lg font-semibold">{c.subject}</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                <T>{c.category ?? ""}</T> · {c.unitName ? `Unit ${c.unitName} · ` : ""}
                {c.property} · <T>{relativeTime(c.createdAt)}</T>
              </p>
              <p className="mt-3 text-sm text-muted-foreground">{c.message}</p>
              {c.photos?.length ? (
                <div className="mt-3">
                  <ComplaintPhotos urls={c.photos} />
                </div>
              ) : null}
              {c.status === "resolved" && c.resolution && (
                <p className="mt-4 rounded-xl bg-success/10 p-3 text-sm text-success">
                  {c.resolution}
                </p>
              )}
              {flags.tasksV2 ? (
                <ComplaintWorkProgress
                  complaintId={c._id}
                  complaintStatus={c.status}
                  progress={progress[c._id]}
                  onConfirmed={() => {
                    void refetch();
                    refetchProgress();
                  }}
                />
              ) : null}
            </div>
          ))
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Log a complaint"}</T>
            </DialogTitle>
            <DialogDescription>
              <T>{"Tell us what's wrong and how urgent it is. The caretaker will be notified."}</T>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                <T>{"Subject"}</T>
              </div>
              <Input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={t("e.g. Leaking kitchen sink")}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="text-sm font-medium text-muted-foreground">
                  <T>{"Category"}</T>
                </div>
                <Select value={category} onValueChange={(v) => setCategory(v as ComplaintCategory)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c} value={c}>
                        <T>{c}</T>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <div className="text-sm font-medium text-muted-foreground">
                  <T>{"Priority"}</T>
                </div>
                <Select value={priority} onValueChange={(v) => setPriority(v as ComplaintPriority)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">
                      <T>{"Low"}</T>
                    </SelectItem>
                    <SelectItem value="medium">
                      <T>{"Medium"}</T>
                    </SelectItem>
                    <SelectItem value="high">
                      <T>{"High"}</T>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                <T>{"Details"}</T>
              </div>
              <Textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={4}
                placeholder={t("Describe the issue…")}
              />
            </div>
            <ComplaintPhotosField urls={photos} onChange={setPhotos} />
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setOpen(false)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button className="rounded-full" onClick={() => void submit()} disabled={pending}>
              <T>{"Submit complaint"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
