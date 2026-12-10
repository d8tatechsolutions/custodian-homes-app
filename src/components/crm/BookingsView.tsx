"use client";

import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { type DataColumn, DataTable } from "@/components/common/DataTable";
import { Input } from "@/components/ui/input";
import type { BookingListItem } from "@/lib/crm/bookings";
import { useT } from "@/lib/i18n/client";
import { useCrm, useCrmData } from "./crm-client";
import { Choice, day, money, Pill } from "./crm-ui";

export const BOOKING_STATUS_LABELS: Record<string, string> = {
  requested: "Requested",
  confirmed: "Booked",
  sold: "Sold",
  cancelled: "Cancelled",
  declined: "Declined",
};

/** Bookings the person may see: who, which unit, money and the agreement timer. */
export function BookingsView() {
  const crm = useCrm();
  const t = useT();
  const [project, setProject] = useState("all");
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(timer);
  }, [q]);
  const list = useCrmData<BookingListItem[]>(
    crm.api("/bookings", {
      project: project === "all" ? undefined : project,
      status: status === "all" || status === "late" ? undefined : status,
      late: status === "late",
      q: query || undefined,
    }),
  );

  const columns: DataColumn<BookingListItem>[] = [
    {
      key: "unit",
      header: t("Unit"),
      cell: (b) => (
        <Link className="font-medium hover:underline" href={crm.href(`/bookings/${b.id}`)}>
          {b.unitName}
          <span className="block text-xs font-normal text-muted-foreground">{b.projectName}</span>
        </Link>
      ),
      sortValue: (b) => b.unitName,
    },
    {
      key: "client",
      header: t("Client"),
      cell: (b) => b.clientName || "—",
      sortValue: (b) => b.clientName,
    },
    {
      key: "status",
      header: t("Status"),
      cell: (b) => (
        <span className="flex flex-wrap items-center gap-1">
          <Pill status={b.status} label={BOOKING_STATUS_LABELS[b.status] ?? b.status} />
          {b.agreementLate && (
            <span className="inline-flex items-center gap-1 text-xs text-destructive">
              <AlertTriangle className="h-3 w-3" />
              {t("Agreement late")}
            </span>
          )}
        </span>
      ),
    },
    {
      key: "price",
      header: t("Price"),
      cell: (b) => money(b.price),
      sortValue: (b) => b.price,
      align: "right",
    },
    {
      key: "paid",
      header: t("Paid"),
      cell: (b) => money(b.paid),
      sortValue: (b) => b.paid ?? 0,
      align: "right",
      hideOnMobile: !crm.seesMoney,
    },
    {
      key: "overdue",
      header: t("Overdue"),
      cell: (b) =>
        b.overdue ? <span className="text-destructive">{money(b.overdue)}</span> : money(b.overdue),
      sortValue: (b) => b.overdue ?? 0,
      align: "right",
    },
    {
      key: "agent",
      header: t("Agent"),
      cell: (b) => b.agentName || b.brokerName || "—",
      hideOnMobile: true,
    },
    {
      key: "date",
      header: t("Booked"),
      cell: (b) => day(b.confirmedAt),
      sortValue: (b) => b.confirmedAt ?? "",
      hideOnMobile: true,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Input
          className="w-full sm:w-64"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("Search client name or phone")}
          aria-label={t("Search bookings")}
        />
        {crm.me.projects.length > 1 && (
          <Choice
            className="w-full sm:w-48"
            value={project}
            onChange={setProject}
            ariaLabel="Project"
            options={[
              ["all", "All projects"],
              ...crm.me.projects.map((p) => [p.id, p.name] as const),
            ]}
          />
        )}
        <Choice
          className="w-full sm:w-48"
          value={status}
          onChange={setStatus}
          ariaLabel="Status"
          options={[
            ["all", "All bookings"],
            ["confirmed", "Booked"],
            ["sold", "Sold"],
            ["cancelled", "Cancelled"],
            ["requested", "Requested on the Marketplace"],
            ["late", "Agreement late"],
          ]}
        />
      </div>
      <DataTable
        rows={list.data ?? []}
        columns={columns}
        getRowId={(b) => b.id}
        loading={list.loading && !list.data}
        error={list.error}
        emptyTitle={t("No bookings yet")}
        emptyDescription={t("Book a unit from a project's stock.")}
      />
    </div>
  );
}
