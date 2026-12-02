"use client";

import { Megaphone, Pin } from "lucide-react";
import { useState } from "react";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { Badge } from "@/components/ui/badge";
import { useAnnouncements } from "@/hooks/use-announcements";
import { formatDate, relativeTime } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { matchesQuery } from "@/lib/search";
import type { Announcement } from "@/types/communications";

const isRecent = (createdAt: string) => Date.now() - new Date(createdAt).getTime() < 3 * 86400000;

/** Tenant announcements body — rendered inside the Messages tabs. */
export function TenantAnnouncementsPanel() {
  const t = useT();
  const { items } = useAnnouncements();
  const [query, setQuery] = useState("");
  const visibleItems = items.filter((a) => matchesQuery(query, a.title, a.body));
  const sorted = [...visibleItems].sort((a: Announcement, b: Announcement) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
  });

  return (
    <>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
          <p className="text-sm text-muted-foreground">
            <T>{"Recent updates"}</T>
          </p>
          <p className="mt-2 font-display text-3xl font-semibold tracking-tight">
            {items.filter((a) => isRecent(a.createdAt ?? "")).length}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
          <p className="text-sm text-muted-foreground">
            <T>{"Pinned"}</T>
          </p>
          <p className="mt-2 font-display text-3xl font-semibold tracking-tight">
            {items.filter((a) => a.pinned).length}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
          <p className="text-sm text-muted-foreground">
            <T>{"All announcements"}</T>
          </p>
          <p className="mt-2 font-display text-3xl font-semibold tracking-tight">
            {visibleItems.length}
          </p>
        </div>
      </div>

      <div className="mt-8 space-y-4">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t("Search announcements…")}
          className="w-full sm:w-56"
        />
        {visibleItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
            <Megaphone className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 font-display text-xl">
              <T>{"No announcements match your search."}</T>
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              <T>{"New updates from the property team will show up here."}</T>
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
                {isRecent(a.createdAt ?? "") && (
                  <Badge variant="outline" className="text-success">
                    <T>{"New"}</T>
                  </Badge>
                )}
                <span className="ml-auto text-xs text-muted-foreground">
                  <T>{a.audience === "all" ? "Everyone" : "Tenants"}</T> ·{" "}
                  <T>{relativeTime(a.createdAt)}</T>
                </span>
              </div>
              <h3 className="mt-3 font-display text-xl font-semibold tracking-tight">{a.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{a.body}</p>
              <div className="mt-4 flex items-center gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{a.author}</span>
                <span>·</span>
                <span>{a.property}</span>
                <span className="hidden sm:inline">· {formatDate(a.createdAt)}</span>
              </div>
            </article>
          ))
        )}
      </div>
    </>
  );
}
