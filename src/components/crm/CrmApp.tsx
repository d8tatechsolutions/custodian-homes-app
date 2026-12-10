"use client";

import { Building } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ComponentType, useMemo } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadError } from "@/components/common/LoadError";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { adminNav, brokerNav } from "@/config/dashboardNav";
import { useCaretakerNav } from "@/hooks/use-caretaker-nav";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import {
  buildQuery,
  type Crm,
  CrmContext,
  type CrmMe,
  type CrmRole,
  useCrmData,
} from "./crm-client";
import { Choice, Loading } from "./crm-ui";

const views = {
  projects: dynamic(() => import("./ProjectsView").then((m) => m.ProjectsView)),
  project: dynamic(() => import("./ProjectView").then((m) => m.ProjectView)),
  bookings: dynamic(() => import("./BookingsView").then((m) => m.BookingsView)),
  booking: dynamic(() => import("./BookingView").then((m) => m.BookingView)),
  leads: dynamic(() => import("./LeadsView").then((m) => m.LeadsView)),
  lead: dynamic(() => import("./LeadView").then((m) => m.LeadView)),
  clients: dynamic(() => import("./ClientsView").then((m) => m.ClientsView)),
  client: dynamic(() => import("./ClientView").then((m) => m.ClientView)),
  campaigns: dynamic(() => import("./CampaignsView").then((m) => m.CampaignsView)),
  approvals: dynamic(() => import("./ApprovalsView").then((m) => m.ApprovalsView)),
  money: dynamic(() => import("./MoneyView").then((m) => m.MoneyView)),
  commission: dynamic(() => import("./CommissionView").then((m) => m.CommissionView)),
  office: dynamic(() => import("./OfficeView").then((m) => m.OfficeView)),
  messages: dynamic(() => import("./MessagesView").then((m) => m.MessagesView)),
  aftercare: dynamic(() => import("./AftercareView").then((m) => m.AftercareView)),
  reports: dynamic(() => import("./ReportsView").then((m) => m.ReportsView)),
  team: dynamic(() => import("./TeamView").then((m) => m.TeamView)),
} satisfies Record<string, ComponentType<{ id?: string }>>;

type ViewKey = keyof typeof views;

interface Tab {
  path: string;
  label: string;
  show: (crm: Crm) => boolean;
}

const TABS: Tab[] = [
  { path: "", label: "Projects", show: () => true },
  {
    path: "/leads",
    label: "Leads",
    show: (c) =>
      c.me.kind === "broker" || c.can("leads_work") || c.can("leads_all") || c.can("leads_add"),
  },
  { path: "/bookings", label: "Bookings", show: () => true },
  { path: "/clients", label: "Clients", show: () => true },
  { path: "/office", label: "Office", show: (c) => c.me.kind !== "broker" },
  { path: "/approvals", label: "Approvals", show: (c) => c.me.kind !== "broker" },
  { path: "/money", label: "Money", show: (c) => c.seesMoney },
  {
    path: "/commission",
    label: "Commission",
    show: (c) => c.seesMoney || c.me.title === "sales" || c.me.kind === "broker",
  },
  { path: "/campaigns", label: "Campaigns", show: (c) => c.can("campaigns_manage") },
  { path: "/messages", label: "Messages", show: (c) => c.can("messages_bulk") },
  { path: "/aftercare", label: "Aftercare", show: (c) => c.can("aftercare_manage") },
  { path: "/reports", label: "Reports", show: (c) => c.can("reports_view") },
  { path: "/team", label: "Sales team", show: (c) => c.isDeveloper },
];

const TITLES: Record<ViewKey, string> = {
  projects: "Sales",
  project: "Project stock",
  bookings: "Bookings",
  booking: "Booking",
  leads: "Leads",
  lead: "Lead",
  clients: "Clients",
  client: "Client",
  campaigns: "Campaigns",
  approvals: "Approvals",
  money: "Money",
  commission: "Commission",
  office: "Office",
  messages: "Messages",
  aftercare: "Aftercare",
  reports: "Reports",
  team: "Sales team",
};

const LISTS: Record<string, [ViewKey, ViewKey | null]> = {
  projects: ["projects", "project"],
  bookings: ["bookings", "booking"],
  leads: ["leads", "lead"],
  clients: ["clients", "client"],
  campaigns: ["campaigns", null],
  approvals: ["approvals", null],
  money: ["money", null],
  commission: ["commission", null],
  office: ["office", null],
  messages: ["messages", null],
  aftercare: ["aftercare", null],
  reports: ["reports", null],
  team: ["team", null],
};

/** Which screen a path inside `/crm` shows. */
function route(segments: string[]): { view: ViewKey; id?: string } | null {
  if (segments.length === 0) return { view: "projects" };
  const entry = LISTS[segments[0]];
  if (!entry || segments.length > 2) return null;
  const [list, detail] = entry;
  if (segments.length === 1) return list === "projects" ? null : { view: list };
  if (!detail || !/^[a-f0-9]{24}$/.test(segments[1])) return null;
  return { view: detail, id: segments[1] };
}

const ROLE_NAMES: Record<CrmRole, string> = {
  admin: "Owner",
  caretaker: "Caretaker",
  broker: "Broker",
};

/** The developer sales system (CRM) for one role: menu, tabs and the screen for the path. */
export function CrmApp({ account: role }: { account: CrmRole }) {
  const t = useT();
  const caretakerNav = useCaretakerNav();
  const nav = role === "admin" ? adminNav : role === "broker" ? brokerNav : caretakerNav;
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const base = `/dashboard/${role}/crm`;
  const segments = pathname.startsWith(base)
    ? pathname.slice(base.length).split("/").filter(Boolean)
    : [];
  const target = route(segments);

  // A broker may sell for several developers: they choose one.
  const developers = useCrmData<{ id: string; name: string }[]>(
    role === "broker" ? "/api/v1/crm/developers" : null,
  );
  const asked = search.get("developer") ?? "";
  const developer =
    role !== "broker"
      ? ""
      : developers.data?.some((d) => d.id === asked)
        ? asked
        : developers.data?.length === 1
          ? developers.data[0].id
          : "";
  const ready = role !== "broker" || Boolean(developer);
  const me = useCrmData<CrmMe>(
    ready ? `/api/v1/crm/me${buildQuery({ developer: developer || undefined })}` : null,
  );

  const crm = useMemo<Crm | null>(() => {
    if (!me.data) return null;
    const data = me.data;
    const keep = (params: Record<string, string | number | boolean | undefined | null> = {}) =>
      buildQuery({ ...params, developer: developer || undefined });
    return {
      me: data,
      role,
      base,
      developer,
      api: (path, params) => `/api/v1/crm${path}${keep(params)}`,
      href: (path) => {
        const [p, q] = path.split("?");
        const params = Object.fromEntries(new URLSearchParams(q ?? ""));
        return `${base}${p}${keep(params)}`;
      },
      can: (permission) => data.kind === "developer" || data.permissions.includes(permission),
      isDeveloper: data.kind === "developer",
      seesMoney: data.kind === "developer" || data.permissions.includes("money_view"),
      reload: me.reload,
    };
  }, [me.data, me.reload, role, base, developer]);

  const View = target ? views[target.view] : null;
  const title = target ? TITLES[target.view] : "Sales";
  const tabs = crm ? TABS.filter((tab) => tab.show(crm)) : [];
  const current = `/${segments[0] ?? ""}`.replace(/^\/$/, "");
  const allowed =
    !target || tabs.some((tab) => tab.path === (current === "/projects" ? "" : current));

  let body: React.ReactNode;
  if (role === "broker" && developers.loading && !developers.data) body = <Loading />;
  else if (role === "broker" && developers.data && developers.data.length === 0) {
    body = (
      <EmptyState
        icon={Building}
        title={t("No projects yet")}
        description={t(
          "When a developer adds you to one of their projects, its leads, units and commission show here.",
        )}
      />
    );
  } else if (role === "broker" && !developer) {
    body = (
      <div className="max-w-sm space-y-2">
        <p className="text-sm text-muted-foreground">
          <T>{"Choose the developer whose projects you are selling."}</T>
        </p>
        <Choice
          value=""
          onChange={(id) => router.replace(`${pathname}?developer=${id}`)}
          options={(developers.data ?? []).map((d) => [d.id, d.name] as const)}
          placeholder="Choose a developer"
        />
      </div>
    );
  } else if (me.error) body = <LoadError message={me.error} />;
  else if (!crm) body = <Loading />;
  else if (!target || !View || !allowed) {
    body = (
      <EmptyState title={t("Page not found")} description={t("This page is not available.")} />
    );
  } else {
    body = (
      <CrmContext.Provider value={crm}>
        <View id={target.id} />
      </CrmContext.Provider>
    );
  }

  return (
    <DashboardShell roleName={ROLE_NAMES[role]} nav={nav} title={t(title)}>
      <div className="space-y-5">
        {role === "broker" && (developers.data?.length ?? 0) > 1 && developer && (
          <div className="max-w-xs">
            <Choice
              value={developer}
              onChange={(id) => router.replace(`${base}?developer=${id}`)}
              options={(developers.data ?? []).map((d) => [d.id, d.name] as const)}
              ariaLabel="Developer"
            />
          </div>
        )}
        {crm && tabs.length > 1 && (
          <nav
            aria-label={t("Sales sections")}
            className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]"
          >
            {tabs.map((tab) => {
              const active =
                tab.path === "" ? current === "" || current === "/projects" : current === tab.path;
              return (
                <Link
                  key={tab.path}
                  href={crm.href(tab.path)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "shrink-0 rounded-full border px-3 py-1.5 text-sm transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(tab.label)}
                  {tab.path === "/approvals" && crm.me.pendingApprovals > 0 && (
                    <span className="ml-1.5 rounded-full bg-destructive px-1.5 text-xs text-destructive-foreground">
                      {crm.me.pendingApprovals}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        )}
        {body}
      </div>
    </DashboardShell>
  );
}
