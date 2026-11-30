"use client";

import { CheckCircle2, Phone, Plus, UserPlus, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { LoadError } from "@/components/common/LoadError";
import { DashboardShell } from "@/components/DashboardShell";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { DashNavItem } from "@/config/dashboardNav";
import {
  LEAD_STATUS_LABELS,
  type Lead,
  NEXT_LEAD_STATUSES,
  useLeadMutations,
  useLeads,
} from "@/hooks/use-leads";
import { useProperties } from "@/hooks/use-properties";
import { LEAD_STATUSES, type LeadStatus } from "@/lib/domain-enums";
import { formatDate } from "@/lib/format";
import { matchesQuery } from "@/lib/search";

const STATUS_CLASS: Record<LeadStatus, string> = {
  new: "border-primary/30 bg-primary/10 text-primary",
  contacted: "border-warning/40 bg-warning/10 text-warning",
  approved: "border-success/40 bg-success/10 text-success",
  rejected: "border-destructive/30 bg-destructive/10 text-destructive",
  converted: "border-border bg-muted text-muted-foreground",
};

const ACTION_LABEL: Record<LeadStatus, string> = {
  new: "",
  contacted: "Mark contacted",
  approved: "Approve",
  rejected: "Reject",
  converted: "Convert to tenant",
};

const EMPTY_FORM = { name: "", phone: "", email: "", propertyId: "", source: "", notes: "" };

interface Props {
  nav: DashNavItem[];
  roleName: string;
  /** Owners and custodians record new leads; the system admin reviews them. */
  canAdd?: boolean;
}

/**
 * Prospective tenants who have not applied through the marketplace (walk-ins,
 * calls, referrals). Each lead moves new → contacted → approved or rejected;
 * an approved lead can be converted into a tenant record. The server enforces
 * the same order and who may see which lead.
 */
export function LeadsView({ nav, roleName, canAdd = true }: Props) {
  const { leads, loading, error, refetch } = useLeads();
  const { createLead, moveLead, pending } = useLeadMutations();
  const { properties } = useProperties();
  const [filter, setFilter] = useState<"all" | LeadStatus>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [converting, setConverting] = useState<Lead | null>(null);

  const propertyTitle = useMemo(
    () => new Map(properties.map((p) => [p._id, p.title])),
    [properties],
  );
  const count = (status: LeadStatus) => leads.filter((l) => l.status === status).length;
  const visible = leads
    .filter((l) => filter === "all" || l.status === filter)
    .filter((l) =>
      matchesQuery(
        query,
        l.name,
        l.phone,
        l.email,
        l.source,
        l.notes,
        propertyTitle.get(l.propertyId),
      ),
    );

  const submit = async () => {
    if (!form.name.trim() || !form.phone.trim()) {
      toast.error("Name and phone are required");
      return;
    }
    try {
      await createLead({
        name: form.name.trim(),
        phone: form.phone.trim(),
        ...(form.email.trim() ? { email: form.email.trim() } : {}),
        ...(form.propertyId ? { propertyId: form.propertyId } : {}),
        ...(form.source.trim() ? { source: form.source.trim() } : {}),
        ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      });
      toast.success("Lead added");
      setOpen(false);
      setForm(EMPTY_FORM);
      refetch();
    } catch (err) {
      toast.error("Could not add the lead", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const move = async (lead: Lead, status: LeadStatus) => {
    try {
      await moveLead(lead._id, status);
      toast.success(
        status === "converted"
          ? `${lead.name} is now a tenant`
          : `${lead.name}: ${LEAD_STATUS_LABELS[status]}`,
      );
      refetch();
    } catch (err) {
      toast.error("Could not update the lead", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <DashboardShell
      roleName={roleName}
      nav={nav}
      title="Leads"
      subtitle="People interested in renting who haven't applied yet: walk-ins, calls and referrals."
    >
      {error ? (
        <LoadError message={error} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <StatCard label="All leads" value={loading ? "…" : leads.length} icon={Users} />
            <StatCard label="New" value={loading ? "…" : count("new")} icon={UserPlus} />
            <StatCard label="Contacted" value={loading ? "…" : count("contacted")} icon={Phone} />
            <StatCard
              label="Approved"
              value={loading ? "…" : count("approved")}
              icon={CheckCircle2}
            />
          </div>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Select value={filter} onValueChange={(v) => setFilter(v as "all" | LeadStatus)}>
                <SelectTrigger aria-label="Lead status" className="w-full sm:w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  {LEAD_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {LEAD_STATUS_LABELS[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Search leads…"
                className="w-full sm:w-64"
              />
            </div>
            {canAdd && (
              <Button className="w-full rounded-full sm:w-auto" onClick={() => setOpen(true)}>
                <Plus className="h-4 w-4" />
                Add lead
              </Button>
            )}
          </div>

          <div className="mt-6">
            {loading ? (
              <p className="text-muted-foreground">Loading leads…</p>
            ) : visible.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
                <Users className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
                <p className="mt-3 font-display text-lg">
                  {leads.length === 0 ? "No leads yet" : "No leads match this view"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {leads.length === 0
                    ? canAdd
                      ? "Add someone who called or walked in, so the team can follow up."
                      : "Leads the owners record will show here."
                    : "Try another status or search."}
                </p>
              </div>
            ) : (
              <ul className="grid gap-4 lg:grid-cols-2">
                {visible.map((lead) => (
                  <li
                    key={lead._id}
                    className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-soft"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words font-medium">{lead.name}</p>
                        <p className="text-sm text-muted-foreground">
                          <a href={`tel:${lead.phone}`} className="hover:underline">
                            {lead.phone}
                          </a>
                          {lead.email && (
                            <>
                              {" · "}
                              <a
                                href={`mailto:${lead.email}`}
                                className="break-all hover:underline"
                              >
                                {lead.email}
                              </a>
                            </>
                          )}
                        </p>
                      </div>
                      <Badge
                        variant="outline"
                        className={`whitespace-nowrap ${STATUS_CLASS[lead.status]}`}
                      >
                        {LEAD_STATUS_LABELS[lead.status]}
                      </Badge>
                    </div>
                    <dl className="mt-3 grid gap-1 text-sm">
                      <div className="flex gap-2">
                        <dt className="text-muted-foreground">Property</dt>
                        <dd className="min-w-0 break-words">
                          {lead.propertyId
                            ? (propertyTitle.get(lead.propertyId) ?? "A property")
                            : "Not set"}
                        </dd>
                      </div>
                      {lead.source && (
                        <div className="flex gap-2">
                          <dt className="text-muted-foreground">Source</dt>
                          <dd className="min-w-0 break-words">{lead.source}</dd>
                        </div>
                      )}
                      <div className="flex gap-2">
                        <dt className="text-muted-foreground">Added</dt>
                        <dd>{formatDate(lead.createdAt)}</dd>
                      </div>
                    </dl>
                    {lead.notes && (
                      <p className="mt-2 break-words text-sm text-muted-foreground">{lead.notes}</p>
                    )}
                    {lead.status === "approved" && !lead.propertyId ? (
                      <p className="mt-4 border-t border-border pt-4 text-sm text-muted-foreground">
                        A tenant needs a property. Add this person again with the property to
                        convert them.
                      </p>
                    ) : (
                      NEXT_LEAD_STATUSES[lead.status].length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
                          {NEXT_LEAD_STATUSES[lead.status].map((next) => (
                            <Button
                              key={next}
                              size="sm"
                              variant={next === "rejected" ? "outline" : "default"}
                              className="rounded-full"
                              disabled={pending}
                              onClick={() =>
                                next === "converted" ? setConverting(lead) : void move(lead, next)
                              }
                            >
                              {ACTION_LABEL[next]}
                            </Button>
                          ))}
                        </div>
                      )
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a lead</DialogTitle>
            <DialogDescription>
              Someone who asked about renting. You can follow up and convert them to a tenant later.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="lead-name">Name</Label>
                <Input
                  id="lead-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  maxLength={100}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lead-phone">Phone</Label>
                <Input
                  id="lead-phone"
                  type="tel"
                  inputMode="tel"
                  placeholder="+254 712 345 678"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  maxLength={30}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-email">Email (optional)</Label>
              <Input
                id="lead-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                maxLength={120}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Property (optional)</Label>
                <Select
                  value={form.propertyId || "none"}
                  onValueChange={(v) => setForm({ ...form, propertyId: v === "none" ? "" : v })}
                >
                  <SelectTrigger aria-label="Property">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No particular property</SelectItem>
                    {properties.map((p) => (
                      <SelectItem key={p._id} value={p._id}>
                        {p.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lead-source">Source (optional)</Label>
                <Input
                  id="lead-source"
                  placeholder="Walk-in, phone call, referral…"
                  value={form.source}
                  onChange={(e) => setForm({ ...form, source: e.target.value })}
                  maxLength={100}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-notes">Notes (optional)</Label>
              <Textarea
                id="lead-notes"
                rows={3}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                maxLength={1000}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button className="rounded-full" disabled={pending} onClick={() => void submit()}>
              Add lead
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!converting} onOpenChange={(o) => !o && setConverting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Convert {converting?.name} to a tenant?</AlertDialogTitle>
            <AlertDialogDescription>
              This creates a tenant record with their name, phone and email
              {converting?.propertyId ? " on the property they asked about" : ""}. They can sign in
              later through the usual invitation. You can then give them a unit from the Tenants
              page.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (converting) void move(converting, "converted");
                setConverting(null);
              }}
            >
              Convert to tenant
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardShell>
  );
}
