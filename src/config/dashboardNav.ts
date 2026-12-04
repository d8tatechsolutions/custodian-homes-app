import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftRight,
  BadgeCheck,
  Bell,
  Briefcase,
  Building,
  Building2,
  Calculator,
  CalendarClock,
  Contact,
  CreditCard,
  DoorOpen,
  FileBarChart,
  FileText,
  Handshake,
  Heart,
  History,
  Home,
  HousePlus,
  KeyRound,
  Link2,
  Mail,
  MessagesSquare,
  Search,
  Settings,
  Shield,
  ShieldQuestion,
  Tags,
  Trash2,
  UserCog,
  Users,
  Wrench,
} from "lucide-react";

export interface DashNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  group?: string;
  /** Only shown when this release flag is on (filtered by DashboardShell). */
  releaseFlag?: "tasksV2" | "brokerBids" | "fxDisplay";
  /** Owner accounts: only shown to these account types (filtered by DashboardShell). */
  accountTypes?: ("owner" | "manager" | "developer")[];
}

export interface NavGroup {
  id: string;
  label: string;
  icon?: LucideIcon;
  items: DashNavItem[];
}

/** Every menu uses these groups, always in this order (decision 2026-12-01). */
const NAV_GROUPS: Record<string, { label: string; icon: LucideIcon }> = {
  overview: { label: "Overview", icon: Home },
  properties: { label: "Properties", icon: Building2 },
  listings: { label: "Listings", icon: Tags },
  home: { label: "My home", icon: DoorOpen },
  search: { label: "Home search", icon: CalendarClock },
  people: { label: "People", icon: Users },
  operations: { label: "Operations", icon: Wrench },
  finance: { label: "Finance", icon: Calculator },
  administration: { label: "Administration", icon: KeyRound },
  account: { label: "Account", icon: Settings },
  // Browse sits at the very bottom of every menu (decision 2026-12-02).
  browse: { label: "Browse", icon: Search },
};
const GROUP_ORDER = Object.keys(NAV_GROUPS);

/**
 * Items gathered by group, groups in the fixed order above. Items keep their
 * order inside a group, so a link added later (a release flag, a privilege)
 * joins its group instead of starting a second one.
 */
export const groupNavItems = (items: DashNavItem[]): NavGroup[] => {
  const byId = new Map<string, NavGroup>();
  for (const item of items) {
    if (!item.group) continue;
    const existing = byId.get(item.group);
    if (existing) {
      existing.items.push(item);
      continue;
    }
    const meta = NAV_GROUPS[item.group];
    byId.set(item.group, {
      id: item.group,
      label: meta?.label ?? item.group,
      icon: meta?.icon,
      items: [item],
    });
  }
  const rank = (id: string) => {
    const index = GROUP_ORDER.indexOf(id);
    return index === -1 ? GROUP_ORDER.length : index;
  };
  return [...byId.values()].sort((a, b) => rank(a.id) - rank(b.id));
};

/** Find a Home for everyone; the Marketplace once broker listings are switched on. */
const browseItems = (): DashNavItem[] => [
  { to: "/properties", label: "Find a Home", icon: Search, group: "browse" },
  {
    to: "/marketplace",
    label: "Marketplace",
    icon: Tags,
    group: "browse",
    releaseFlag: "brokerBids",
  },
];

const isActiveRoute = (to: string, pathname: string): boolean => {
  const isRoot = /^\/dashboard\/[^/]+$/.test(to);
  return isRoot ? pathname === to : pathname === to || pathname.startsWith(`${to}/`);
};

export const findGroupForPath = (groups: NavGroup[], pathname: string): string | null => {
  for (const group of groups) {
    if (group.items.some((item) => isActiveRoute(item.to, pathname))) return group.id;
  }
  return null;
};

type Role = import("@/lib/roles").Role;

interface Section {
  slug: string;
  label: string;
  icon: LucideIcon;
  group: string;
}

const baseSections = [
  { slug: "", label: "Overview", icon: Home, group: "overview" },
  { slug: "/portfolio", label: "Portfolio", icon: Building2, group: "properties" },
  { slug: "/units", label: "Units", icon: DoorOpen, group: "properties" },
  { slug: "/tenants", label: "Tenants", icon: Users, group: "people" },
  { slug: "/applications", label: "Applications", icon: FileText, group: "people" },
  { slug: "/move-requests", label: "Move Requests", icon: ArrowLeftRight, group: "people" },
  { slug: "/leads", label: "Leads", icon: Contact, group: "people" },
  { slug: "/team", label: "Team", icon: UserCog, group: "people" },
  { slug: "/brokers", label: "Brokers", icon: Shield, group: "people" },
  { slug: "/tasks", label: "Tasks & Maintenance", icon: Wrench, group: "operations" },
  { slug: "/visits", label: "Visits", icon: CalendarClock, group: "operations" },
  { slug: "/accounting", label: "Accounting", icon: Calculator, group: "operations" },
  { slug: "/reports", label: "Reports", icon: FileBarChart, group: "operations" },
  { slug: "/communications", label: "Communications", icon: MessagesSquare, group: "operations" },
  { slug: "/documents", label: "Tenant Documents", icon: FileText, group: "operations" },
  { slug: "/notifications", label: "Notifications", icon: Bell, group: "account" },
  { slug: "/settings", label: "Settings", icon: Settings, group: "account" },
  { slug: "/history", label: "History", icon: History, group: "account" },
] satisfies readonly Section[];

const caretakerSections = baseSections.filter(
  (s) =>
    s.slug !== "/tenants" &&
    s.slug !== "/leads" &&
    s.slug !== "/team" &&
    s.slug !== "/applications" &&
    s.slug !== "/brokers",
);
const custodianSections = baseSections.filter((s) =>
  [
    "",
    "/portfolio",
    "/units",
    "/tenants",
    "/applications",
    "/move-requests",
    "/leads",
    "/team",
    "/visits",
    "/accounting",
    "/communications",
    "/notifications",
    "/settings",
    "/history",
  ].includes(s.slug),
);
const systemAdminSections = baseSections.filter((s) =>
  [
    "",
    "/portfolio",
    "/tenants",
    "/leads",
    "/visits",
    "/communications",
    "/notifications",
    "/accounting",
    "/settings",
    "/history",
  ].includes(s.slug),
);

const brokerSections = [
  { slug: "", label: "Overview", icon: Home, group: "overview" },
  { slug: "/listings", label: "Market Listings", icon: Building2, group: "listings" },
  { slug: "/developments", label: "Developments", icon: Building, group: "listings" },
  { slug: "/authorizations", label: "Authorizations", icon: UserCog, group: "people" },
  { slug: "/prospects", label: "Prospects", icon: Users, group: "people" },
  { slug: "/messages", label: "Messages", icon: MessagesSquare, group: "operations" },
  { slug: "/commissions", label: "Commissions", icon: Calculator, group: "finance" },
  { slug: "/profile", label: "Broker Profile", icon: UserCog, group: "account" },
  { slug: "/settings", label: "Settings", icon: Settings, group: "account" },
  { slug: "/history", label: "History", icon: History, group: "account" },
] satisfies readonly Section[];

export const buildDashboardNav = (role: Exclude<Role, "tenant" | "member">): DashNavItem[] => {
  const base = `/dashboard/${role}`;
  let sectionsToUse = baseSections;
  if (role === "caretaker") sectionsToUse = caretakerSections;
  if (role === "custodian") sectionsToUse = custodianSections;
  if (role === "system-admin") sectionsToUse = systemAdminSections;
  if (role === "broker") sectionsToUse = brokerSections;
  const own = sectionsToUse.map((s) => ({
    to: `${base}${s.slug}`,
    label: s.label,
    icon: s.icon,
    group: s.group,
  }));
  return [...own, ...browseItems()];
};

export const adminNav: DashNavItem[] = [
  ...buildDashboardNav("admin"),
  {
    // Owners sell a property or a unit on the Marketplace (decision 2026-12-02).
    to: "/dashboard/admin/sales",
    label: "Homes for sale",
    icon: HousePlus,
    group: "properties",
    releaseFlag: "brokerBids",
  },
  {
    // Developers: projects, price lists, reservations and payment plans (decision 2026-12-03).
    to: "/dashboard/admin/developments",
    label: "Developments",
    icon: Building,
    group: "properties",
    accountTypes: ["developer"],
  },
  {
    // Property managers: appoint one per property, statements (decision 2026-12-03).
    to: "/dashboard/admin/management",
    label: "Management",
    icon: Briefcase,
    group: "people",
  },
  {
    to: "/dashboard/admin/access",
    label: "Access",
    icon: KeyRound,
    group: "administration",
  },
  {
    to: "/dashboard/admin/commissions",
    label: "Commissions",
    icon: Calculator,
    group: "finance",
  },
  {
    to: "/dashboard/admin/contact-messages",
    label: "Contact Messages",
    icon: Mail,
    group: "administration",
  },
];
export const caretakerNav = buildDashboardNav("caretaker");
export const custodianNav: DashNavItem[] = [
  ...buildDashboardNav("custodian"),
  // Tasks & Maintenance v2 gives custodians a tasks hub; hidden until the flag is on.
  {
    to: "/dashboard/custodian/tasks",
    label: "Tasks & Maintenance",
    icon: Wrench,
    group: "operations",
    releaseFlag: "tasksV2",
  },
  // Custodians approve broker requests on properties whose owner has no account.
  {
    to: "/dashboard/custodian/brokers",
    label: "Broker requests",
    icon: Handshake,
    group: "people",
    releaseFlag: "brokerBids",
  },
];
export const brokerNav = buildDashboardNav("broker");

export const caretakerNavWithTenants: DashNavItem[] = [
  ...caretakerNav,
  { to: "/dashboard/caretaker/tenants", label: "Tenants", icon: Users, group: "people" },
  {
    to: "/dashboard/caretaker/applications",
    label: "Applications",
    icon: FileText,
    group: "people",
  },
];

export const systemAdminNav: DashNavItem[] = [
  ...buildDashboardNav("system-admin"),
  {
    to: "/dashboard/system-admin/users",
    label: "Users & Roles",
    icon: Users,
    group: "administration",
  },
  {
    to: "/dashboard/system-admin/property-types",
    label: "Property Types",
    icon: Tags,
    group: "administration",
  },
  {
    to: "/dashboard/system-admin/recycle-bin",
    label: "Recycle Bin",
    icon: Trash2,
    group: "administration",
  },
  {
    // Owner accounts checked before their listings go public (decision 2026-12-03).
    to: "/dashboard/system-admin/verifications",
    label: "Verifications",
    icon: BadgeCheck,
    group: "administration",
  },
  {
    to: "/dashboard/system-admin/claims",
    label: "Property Claims",
    icon: ShieldQuestion,
    group: "administration",
  },
  {
    to: "/dashboard/system-admin/attributions",
    label: "Attributions",
    icon: Link2,
    group: "administration",
  },
  {
    to: "/dashboard/system-admin/commissions",
    label: "Commissions",
    icon: Calculator,
    group: "finance",
  },
  {
    to: "/dashboard/system-admin/marketplace",
    label: "Brokers & Listings",
    icon: Shield,
    group: "administration",
    // Always shown: Find a Home properties the automatic check sends to a person are reviewed here.
  },
];

interface TenantSection {
  slug: string;
  label: string;
  icon: LucideIcon;
  group: string;
  external?: string;
}

const tenantSections: TenantSection[] = [
  { slug: "", label: "Overview", icon: Home, group: "overview" },
  { slug: "/home", label: "My Home", icon: DoorOpen, group: "home" },
  { slug: "/visits", label: "Visits", icon: CalendarClock, group: "home" },
  { slug: "/payments", label: "Payments", icon: CreditCard, group: "home" },
  { slug: "/requests", label: "Requests", icon: ArrowLeftRight, group: "home" },
  { slug: "/messages", label: "Messages", icon: MessagesSquare, group: "home" },
  { slug: "/documents", label: "Documents", icon: FileText, group: "home" },
  { slug: "/purchases", label: "Purchases", icon: HousePlus, group: "home" },
  {
    slug: "/browse",
    label: "Find a Home",
    icon: Search,
    group: "browse",
    external: "/properties",
  },
  { slug: "/favourites", label: "Favourites", icon: Heart, group: "browse" },
  { slug: "/notifications", label: "Notifications", icon: Bell, group: "account" },
  { slug: "/settings", label: "Settings", icon: Settings, group: "account" },
  { slug: "/history", label: "History", icon: History, group: "account" },
];

export const tenantNav: DashNavItem[] = [
  ...tenantSections.map((s) => ({
    to: s.external ?? `/dashboard/tenant${s.slug}`,
    label: s.label,
    icon: s.icon,
    group: s.group,
  })),
  // The Marketplace joins Browse once broker listings are switched on.
  ...browseItems().filter((item) => item.to === "/marketplace"),
];

/**
 * Members look for a home (decision 2026-12-03): visits, applications, saved
 * homes and their account. Browse stays the last group.
 */
const memberSections: TenantSection[] = [
  { slug: "", label: "Overview", icon: Home, group: "overview" },
  { slug: "/visits", label: "Visits", icon: CalendarClock, group: "search" },
  { slug: "/applications", label: "Applications", icon: FileText, group: "search" },
  { slug: "/purchases", label: "Purchases", icon: HousePlus, group: "search" },
  // Former tenants keep their invoices and receipts (decision 2026-12-03).
  { slug: "/payments", label: "Rent history", icon: CreditCard, group: "account" },
  {
    slug: "/browse",
    label: "Find a Home",
    icon: Search,
    group: "browse",
    external: "/properties",
  },
  { slug: "/favourites", label: "Favourites", icon: Heart, group: "browse" },
  { slug: "/notifications", label: "Notifications", icon: Bell, group: "account" },
  { slug: "/settings", label: "Settings", icon: Settings, group: "account" },
  { slug: "/history", label: "History", icon: History, group: "account" },
];

export const memberNav: DashNavItem[] = [
  ...memberSections.map((s) => ({
    to: s.external ?? `/dashboard/member${s.slug}`,
    label: s.label,
    icon: s.icon,
    group: s.group,
  })),
  ...browseItems().filter((item) => item.to === "/marketplace"),
];

export const tenantSubRoutes = tenantSections
  .filter((s) => !s.external && s.slug)
  .map((s) => `/dashboard/tenant${s.slug}`);
