"use client";

import { Building, Copy, MapPin } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import type { StockView } from "@/lib/crm/stock";
import { useT } from "@/lib/i18n/client";
import { type CrmProject, useCrm, useCrmData } from "./crm-client";
import { Pill } from "./crm-ui";

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  selling: "Selling",
  completed: "Completed",
  handed_over: "Handed over",
};

export async function copyLink(path: string, t: ReturnType<typeof useT>) {
  const url = path.startsWith("http") ? path : `${window.location.origin}${path}`;
  try {
    await navigator.clipboard.writeText(url);
    toast.success(t("Link copied"));
  } catch {
    toast.error(t("Could not copy. Copy it from here: {url}", { url }));
  }
}

/** The projects the person sells, each with where its units stand. */
export function ProjectsView() {
  const crm = useCrm();
  const t = useT();
  if (crm.me.projects.length === 0) {
    return (
      <EmptyState
        icon={Building}
        title={t("No projects yet")}
        description={t(
          crm.isDeveloper
            ? "Make a project under Developments first; it shows here with its units for sale."
            : "Projects you sell show here.",
        )}
        action={
          crm.isDeveloper ? (
            <Button asChild className="rounded-full">
              <Link href="/dashboard/admin/developments">
                <T>{"Go to Developments"}</T>
              </Link>
            </Button>
          ) : undefined
        }
      />
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {crm.me.projects.map((p) => (
        <ProjectTile key={p.id} project={p} />
      ))}
    </div>
  );
}

function ProjectTile({ project }: { project: CrmProject }) {
  const crm = useCrm();
  const t = useT();
  const stock = useCrmData<StockView & { link: string }>(crm.api(`/projects/${project.id}`));
  const totals = stock.data?.totals;
  const parts: [string, number, string][] = totals
    ? [
        ["Available", totals.available, "bg-success"],
        ["Held", totals.held, "bg-warning"],
        ["Booked", totals.booked, "bg-primary"],
        ["Sold", totals.sold, "bg-foreground/60"],
        ["Off sale", totals.offSale + totals.allocated, "bg-muted-foreground/40"],
      ]
    : [];
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-lg">{project.name}</h2>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3" />
            {[project.location, project.zone].filter(Boolean).join(" · ") || "—"}
          </p>
        </div>
        <Pill
          status={project.status === "selling" ? "available" : "muted"}
          label={STATUS_LABELS[project.status] ?? project.status}
        />
      </div>
      {totals && totals.total > 0 ? (
        <>
          <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            {parts.map(([label, n, color]) =>
              n > 0 ? (
                <span
                  key={label}
                  className={color}
                  style={{ width: `${(n / totals.total) * 100}%` }}
                />
              ) : null,
            )}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {parts.map(([label, n]) => (
              <li key={label}>
                {t(label)}: <span className="font-medium text-foreground">{n}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          <T>{stock.loading ? "Loading…" : "No units are priced yet."}</T>
        </p>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        <Button asChild size="sm" className="rounded-full">
          <Link href={crm.href(`/projects/${project.id}`)}>
            <T>{"Open stock"}</T>
          </Link>
        </Button>
        {stock.data?.link && (
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={() => void copyLink(stock.data?.link ?? "", t)}
          >
            <Copy className="h-4 w-4" />
            <T>{crm.me.kind === "broker" ? "Copy my link" : "Copy project link"}</T>
          </Button>
        )}
      </div>
    </div>
  );
}
