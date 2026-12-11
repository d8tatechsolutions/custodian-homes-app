"use client";

import { BellOff, ChevronRight, Clock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useNotificationMutations } from "@/hooks/use-notifications";
import { useUnreadCount } from "@/hooks/use-unread-count";
import { relativeTime } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isInAppPath } from "@/lib/in-app-path";
import { isUserFacingError } from "@/lib/public-error";
import { cn } from "@/lib/utils";
import type { AppNotification } from "@/types/notifications";

const PAGE_LIMIT = 20;

type Tab = "all" | "unread";

const TYPE_LABELS: Record<AppNotification["type"], string> = {
  "invoice:paid": "Invoice paid",
  "invoice:overdue": "Invoice overdue",
  "lease:expiring": "Lease expiring",
  "complaint:created": "Complaint received",
  "complaint:status-changed": "Complaint updated",
  "chat:reply": "New message",
  "chat:request": "Message request",
  "chat:request-decided": "Message request decided",
  announcement: "Announcement",
  "move-request:created": "Move request",
  "move-request:decided": "Move request decided",
  "unit:available": "Unit available",
  "task:assigned": "Task assigned",
  "task:reminder": "Task reminder",
  "task:cost-approval": "Approval needed",
  "task:cost-decided": "Cost decision",
  "task:update": "Maintenance update",
  "broker:bid": "Broker request",
  "broker:listing": "Broker listing",
  "listing:flagged": "Listing flagged",
  "team:request": "Team request",
  "team:request-decided": "Team request answered",
  "team:membership-ended": "Team change",
  "tenancy:request": "Tenancy invitation",
  "tenancy:request-decided": "Tenancy invitation answered",
  "manager:appointment": "Management request",
  "manager:appointment-decided": "Management request answered",
  "manager:appointment-ended": "Management ended",
  "manager:remittance": "Money sent on",
  "manager:statement": "Monthly report",
  "account:verification": "Account verification",
  "invoice:payment-review": "Payment to review",
  "invoice:late-fee": "Late fee",
  "invoice:reminder": "Rent reminder",
  "invoice:overdue-summary": "Overdue rent",
  "invoice:issued": "New invoice",
  "invoice:receipt": "Receipt",
  "invoice:charge-dispute": "Charge disputed",
  "broker:commission": "Commission",
  "account:cleanup": "Your account",
  "application:moving-in": "Moving in",
  "application:decided": "Application",
  "deposit:deductions": "Deposit",
  "lease:rent-change": "Rent change",
  "lease:renewal": "Lease renewal",
  "development:reservation": "Reservation",
  "development:update": "Project update",
  "development:broker": "Development",
  "development:handover": "Handover",
  "development:instalment": "Payment plan",
  "crm:approval": "Approval",
  "crm:lead": "Lead",
  "crm:hold": "Unit hold",
  "crm:booking": "Booking",
  "crm:meeting": "Meeting",
  "crm:lobby": "Visitor",
  "crm:task": "Sales task",
  "crm:payment": "Payment",
  "crm:commission": "Commission",
  "crm:document": "Document",
  "crm:handover": "Handover",
  "crm:defect": "Defect",
  "identity:check": "Identity check",
  "security:alert": "Account alert",
  "property:claim-decided": "Property claim",
  "property:claim-submitted": "Claim to review",
  "visit:booked": "Visit booked",
  "visit:cancelled": "Visit cancelled",
  "visit:reminder": "Visit reminder",
  "visit:reserved": "Unit reserved",
  "visit:outcome": "Visit outcome",
  "sale:listing": "Home for sale",
  "property:listing": "Find a Home listing",
  "sale:enquiry": "Buyer enquiry",
  "sale:broker": "Sale broker",
  "sale:commission": "Sale commission",
};

type BadgePropsVariant = "default" | "destructive" | "secondary" | "outline";

const typeVariant = (type: AppNotification["type"]): BadgePropsVariant => {
  switch (type) {
    case "invoice:overdue":
    case "lease:expiring":
    case "listing:flagged":
      return "destructive";
    case "complaint:created":
    case "complaint:status-changed":
      return "outline";
    case "chat:reply":
    case "chat:request":
    case "announcement":
      return "secondary";
    case "chat:request-decided":
      return "outline";
    default:
      return "default";
  }
};

export const NotificationsList = () => {
  const t = useT();
  const router = useRouter();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [pagination, setPagination] = useState<{
    page: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  }>({ page: 1, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const { markRead, markAllRead, pending } = useNotificationMutations();
  const { count } = useUnreadCount();

  const fetchPage = useCallback(
    async (page: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: String(PAGE_LIMIT),
        });
        if (tab === "unread") params.set("unread", "true");
        const res = await fetch(`/api/v1/notifications?${params}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to load notifications");
        setNotifications(json.data);
        setPagination(
          json.pagination ?? {
            page,
            total: 0,
            totalPages: 0,
            hasNextPage: false,
            hasPrevPage: false,
          },
        );
        setError(null);
      } catch (err) {
        setError(isUserFacingError(err) ? err.message : "Network error");
      } finally {
        setLoading(false);
      }
    },
    [tab],
  );

  useEffect(() => {
    void fetchPage(1);
  }, [fetchPage]);

  const handleMarkRead = useCallback(
    async (id: string) => {
      try {
        await markRead(id);
        setNotifications((items) =>
          items.map((n) => (n._id === id ? { ...n, readAt: new Date().toISOString() } : n)),
        );
      } catch {
        // Best-effort; navigation still happens.
      }
    },
    [markRead],
  );

  const handleMarkAllRead = useCallback(async () => {
    try {
      await markAllRead();
      setNotifications((items) => items.map((n) => ({ ...n, readAt: new Date().toISOString() })));
      void fetchPage(1);
    } catch {
      // Best-effort.
    }
  }, [markAllRead, fetchPage]);

  const filtered = useMemo(
    () => (tab === "all" ? notifications : notifications.filter((n) => !n.readAt)),
    [notifications, tab],
  );

  const unreadTotal = notifications.filter((n) => !n.readAt).length;

  if (loading) {
    return (
      <div className="rounded-2xl border border-border bg-card p-12 text-center shadow-soft">
        <Clock className="mx-auto h-10 w-10 text-muted-foreground" />
        <h2 className="mt-4 font-display text-lg font-semibold">
          <T>{"Loading notifications…"}</T>
        </h2>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-border bg-card p-12 text-center shadow-soft">
        <BellOff className="mx-auto h-10 w-10 text-muted-foreground" />
        <h2 className="mt-4 font-display text-lg font-semibold">
          <T>{"Couldn't load notifications"}</T>
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">{error}</p>
        <Button onClick={() => void fetchPage(1)}>
          <T>{"Try again"}</T>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* The page title already says "Notifications"; this row is the count and actions. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {unreadTotal > 0 ? t("{n} unread", { n: unreadTotal }) : t("You're all caught up")}
        </p>
        {/* Wraps on phones: Kiswahili labels are longer. */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-card p-1">
            {[
              { value: "all", label: t("All") },
              { value: "unread", label: count > 0 ? t("Unread ({n})", { n: count }) : t("Unread") },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={tab === option.value}
                onClick={() => setTab(option.value as Tab)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-all ${
                  tab === option.value
                    ? "bg-primary text-primary-foreground shadow-soft"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <T>{option.label ?? ""}</T>
              </button>
            ))}
          </div>
          {notifications.length > 0 && (
            <Button variant="outline" size="sm" disabled={pending} onClick={handleMarkAllRead}>
              <T>{"Mark all read"}</T>
            </Button>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        {filtered.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            <T>{tab === "unread" ? "No unread notifications." : "No notifications yet."}</T>
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {filtered.map((notification) => {
              const isUnread = !notification.readAt;
              return (
                <li key={notification._id}>
                  <button
                    type="button"
                    className={cn(
                      "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30 sm:px-5",
                      isUnread && "bg-muted/40",
                    )}
                    onClick={() => {
                      void handleMarkRead(notification._id);
                      if (isInAppPath(notification.link)) void router.push(notification.link);
                    }}
                  >
                    <span
                      className={cn(
                        "mt-2 inline-flex h-2 w-2 shrink-0 rounded-full",
                        isUnread ? "bg-primary" : "bg-muted-foreground/30",
                      )}
                      aria-hidden="true"
                    />
                    <span className="sr-only">
                      <T>{isUnread ? "Unread: " : ""}</T>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-medium">
                          <T>{notification.title}</T>
                        </span>
                        <Badge
                          variant={typeVariant(notification.type)}
                          className="whitespace-nowrap"
                        >
                          <T>{TYPE_LABELS[notification.type] ?? ""}</T>
                        </Badge>
                      </span>
                      {notification.body && (
                        <span className="mt-0.5 block break-words text-sm text-muted-foreground">
                          <T>{notification.body}</T>
                        </span>
                      )}
                      <span className="mt-1 block text-xs text-muted-foreground">
                        <T>{relativeTime(notification.createdAt, t)}</T>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <div className="text-muted-foreground">
            <T>{"Page"}</T> {pagination.page} <T>{"of"}</T> {pagination.totalPages}
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              disabled={!pagination.hasPrevPage || pending}
              onClick={() => void fetchPage(pagination.page - 1)}
            >
              <ChevronRight className="h-4 w-4 rotate-180" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!pagination.hasNextPage || pending}
              onClick={() => void fetchPage(pagination.page + 1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
