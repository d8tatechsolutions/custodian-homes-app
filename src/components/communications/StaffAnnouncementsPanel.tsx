"use client";

import { Megaphone, Pin, Plus, Send, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useAnnouncementMutations, useAnnouncements } from "@/hooks/use-announcements";
import { useAuth } from "@/hooks/use-auth";
import { useProperties } from "@/hooks/use-properties";
import { formatDate, relativeTime } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { matchesQuery } from "@/lib/search";
import type { Announcement } from "@/types/communications";

/**
 * Owner/caretaker announcements manager. Owners may delete anything in their
 * portfolio; caretakers may only delete postings they authored (matching the
 * DELETE route's rules).
 */
export function StaffAnnouncementsPanel() {
  const t = useT();
  const { user } = useAuth();
  const { items, refetch } = useAnnouncements();
  const { createAnnouncement, deleteAnnouncement, pending } = useAnnouncementMutations();
  const { properties } = useProperties();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<Announcement["audience"]>("tenants");
  // "all" = portfolio-wide; anything else is a property id.
  const [scope, setScope] = useState("all");
  const [pinned, setPinned] = useState(false);

  const visible = items.filter((a) => matchesQuery(query, a.title, a.body));
  const sorted = [...visible].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
  });

  const pinnedCount = items.filter((a) => a.pinned).length;
  const tenantVisibleCount = items.filter(
    (a) => a.audience === "tenants" || a.audience === "all",
  ).length;

  const canDelete = (announcement: Announcement) =>
    user?.role !== "caretaker" || announcement.authorId === user?.id;

  const submit = async () => {
    if (!title.trim() || !body.trim()) {
      toast.error(t("Title and message are required"));
      return;
    }
    try {
      await createAnnouncement({
        title: title.trim(),
        body: body.trim(),
        audience,
        pinned,
        propertyId: scope === "all" ? undefined : scope,
      });
      toast.success(t("Announcement published"), {
        description:
          audience === "all"
            ? t("Visible to everyone.")
            : audience === "staff"
              ? t("Visible to staff.")
              : t("Visible to tenants."),
      });
      refetch();
      setTitle("");
      setBody("");
      setAudience("tenants");
      setScope("all");
      setPinned(false);
      setOpen(false);
    } catch (err) {
      toast.error(isUserFacingError(err) ? err.message : t("Failed to publish announcement"));
    }
  };

  const remove = async (announcement: Announcement) => {
    try {
      await deleteAnnouncement(announcement._id);
      toast.info(t("Announcement removed"));
      refetch();
    } catch (err) {
      toast.error(isUserFacingError(err) ? err.message : t("Failed to delete announcement"));
    }
  };

  return (
    <>
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <StatCard label="Published" value={items.length} icon={Megaphone} />
        <StatCard label="Pinned" value={pinnedCount} icon={Pin} hint="Shown at the top" />
        <StatCard
          label="Visible to tenants"
          value={tenantVisibleCount}
          icon={Users}
          hint="Tenant or everyone audience"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold">
            <T>{"Announcements"}</T>
          </h2>
          <p className="text-sm text-muted-foreground">
            {items.length} <T>{"published · tenants see these on their dashboard"}</T>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={t("Search announcements…")}
            className="w-full sm:w-56"
          />
          <Button className="rounded-full" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            <T>{"New announcement"}</T>
          </Button>
        </div>
      </div>

      <div className="mt-6 space-y-4">
        {sorted.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
            <Megaphone className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 font-display text-xl">
              <T>{"No announcements yet"}</T>
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              <T>{"Publish the first one — tenants will see it instantly."}</T>
            </p>
          </div>
        ) : (
          sorted.map((a) => (
            <article
              key={a._id}
              className="rounded-2xl border border-border bg-card p-6 shadow-soft"
            >
              <div className="flex flex-wrap items-center gap-2">
                {a.pinned && (
                  <Badge className="gap-1 bg-primary/10 text-primary hover:opacity-100">
                    <Pin className="h-3 w-3" />
                    <T>{"Pinned"}</T>
                  </Badge>
                )}
                <Badge variant="outline" className="capitalize">
                  <T>
                    {a.audience === "all"
                      ? "Everyone"
                      : a.audience === "staff"
                        ? "Staff"
                        : "Tenants"}
                  </T>
                </Badge>
                <span className="ml-auto text-xs text-muted-foreground">
                  <T>{relativeTime(a.createdAt)}</T>
                </span>
                {canDelete(a) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${a.title}`}
                    className="h-8 w-8 text-muted-foreground hover:text-destructive"
                    onClick={() => void remove(a)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <h3 className="mt-3 font-display text-xl font-semibold tracking-tight">{a.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{a.body}</p>
              <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
                {a.author} <T>{"· posted"}</T> {formatDate(a.createdAt)}
              </p>
            </article>
          ))
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"New announcement"}</T>
            </DialogTitle>
            <DialogDescription>
              <T>{"Tenants will see this in their dashboard."}</T>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                <T>{"Title"}</T>
              </div>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("e.g. Security guard shift change")}
              />
            </div>
            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                <T>{"Message"}</T>
              </div>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={4}
                placeholder={t("Write the announcement…")}
              />
            </div>
            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                <T>{"Send to"}</T>
              </div>
              <Select value={scope} onValueChange={setScope}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    <T>{"All properties"}</T>
                  </SelectItem>
                  {properties.map((property) => (
                    <SelectItem key={property._id} value={property._id}>
                      {property.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between gap-4">
              <div className="flex-1 space-y-1.5">
                <div className="text-sm font-medium text-muted-foreground">
                  <T>{"Audience"}</T>
                </div>
                <Select
                  value={audience}
                  onValueChange={(v) => setAudience(v as Announcement["audience"])}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="tenants">
                      <T>{"Tenants only"}</T>
                    </SelectItem>
                    <SelectItem value="all">
                      <T>{"Everyone"}</T>
                    </SelectItem>
                    <SelectItem value="staff">
                      <T>{"Staff only"}</T>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2 pt-6">
                <Switch checked={pinned} onCheckedChange={setPinned} />
                <span className="text-sm text-muted-foreground">
                  <T>{"Pin"}</T>
                </span>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setOpen(false)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button className="rounded-full" disabled={pending} onClick={() => void submit()}>
              <Send className="h-4 w-4" />
              <T>{"Publish"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
