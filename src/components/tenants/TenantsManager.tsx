"use client";

import { CheckCircle2, Clock, Copy, DoorOpen, Loader2, Plus, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CountryCodeSelect } from "@/components/account/CountryCodeSelect";
import { LoadError } from "@/components/common/LoadError";
import { TitleCell } from "@/components/common/TitleCell";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import { InviteTenantDialog } from "@/components/tenants/InviteTenantDialog";
import { TenantCreditDialog } from "@/components/tenants/TenantCreditDialog";
import { TenantDepositDialog } from "@/components/tenants/TenantDepositDialog";
import { TenantLeaseDialog } from "@/components/tenants/TenantLeaseDialog";
import {
  AlertDialog,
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
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { DashNavItem } from "@/config/dashboardNav";
import { useProperties } from "@/hooks/use-properties";
import {
  type Tenant,
  type TenantInput,
  type TenantStatus,
  type TenantType,
  useTenantMutations,
  useTenants,
} from "@/hooks/use-tenants";
import { useUnits } from "@/hooks/use-units";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isAccessNotice } from "@/lib/not-assigned";
import { DEFAULT_COUNTRY, formatPhone, isValidMobile, parsePhone, toE164 } from "@/lib/phone";
import { isUserFacingError } from "@/lib/public-error";
import { matchesQuery } from "@/lib/search";

type StatusFilter = "all" | TenantStatus;

interface TenantFormState {
  name: string;
  email: string;
  phone: string;
  propertyId: string;
  type: TenantType;
  status: TenantStatus;
  notes: string;
  /** Doesn't use the platform: no account is made and nothing is sent. */
  noAccount: boolean;
}

const emptyForm: TenantFormState = {
  name: "",
  email: "",
  phone: "",
  propertyId: "",
  type: "residential",
  status: "pending",
  notes: "",
  noAccount: false,
};

const statusClass: Record<TenantStatus, string> = {
  active: "bg-success/15 text-success",
  pending: "bg-warning/15 text-warning",
  rejected: "bg-destructive/15 text-destructive",
};

interface TenantsManagerProps {
  nav: DashNavItem[];
  roleName: string;
  canSetStatus: boolean;
  allowedProperties?: string[];
  /** When false, hides the assign/vacate unit actions (defaults to canSetStatus). */
  canAssignUnits?: boolean;
}

export const TenantsManager = ({
  nav,
  roleName,
  canSetStatus,
  allowedProperties,
  canAssignUnits = canSetStatus,
}: TenantsManagerProps) => {
  const t = useT();
  const { tenants, loading, error, refetch } = useTenants();
  const { properties } = useProperties();
  const { createTenant, updateTenant, deleteTenant, assignUnit, vacateUnit, pending } =
    useTenantMutations();

  const [tab, setTab] = useState<StatusFilter>("all");
  const [propertyFilter, setPropertyFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Tenant | null>(null);
  const [form, setForm] = useState<TenantFormState>(emptyForm);
  const [formErrors, setFormErrors] = useState<{
    name?: string;
    email?: string;
    phone?: string;
    propertyId?: string;
  }>({});
  const [dial, setDial] = useState(DEFAULT_COUNTRY.dial);
  const [credentials, setCredentials] = useState<{ phone: string; password: string } | null>(null);
  const [deleting, setDeleting] = useState<Tenant | null>(null);
  const [assigning, setAssigning] = useState<Tenant | null>(null);
  const [assignUnitId, setAssignUnitId] = useState("");
  const [vacating, setVacating] = useState<Tenant | null>(null);
  const [inviting, setInviting] = useState<Tenant | null>(null);
  // Credit from overpayments, and refunds (decisions PAY-1, PAY-8).
  const [crediting, setCrediting] = useState<Tenant | null>(null);
  // Deposits: recorded, deductions at move-out, settled (decisions DEP-1..DEP-3).
  const [depositFor, setDepositFor] = useState<Tenant | null>(null);
  const [leaseFor, setLeaseFor] = useState<Tenant | null>(null);

  const assignPropertyId = assigning?.propertyId;
  const {
    units: vacantUnits,
    loading: unitsLoading,
    error: unitsError,
  } = useUnits(
    { propertyId: assignPropertyId, status: "available" },
    { fetchAll: true, enabled: !!assignPropertyId },
  );

  const propertyOptions = useMemo(() => {
    if (!allowedProperties) return properties;
    return properties.filter((p) => allowedProperties.includes(p._id));
  }, [properties, allowedProperties]);

  const propertyTitleById = useMemo(
    () => Object.fromEntries(properties.map((p) => [p._id, p.title])),
    [properties],
  );

  const counts: Record<StatusFilter, number> = useMemo(
    () => ({
      all: tenants.length,
      pending: tenants.filter((t) => t.status === "pending").length,
      active: tenants.filter((t) => t.status === "active").length,
      rejected: tenants.filter((t) => t.status === "rejected").length,
    }),
    [tenants],
  );

  const visible = useMemo(
    () =>
      tenants.filter(
        (t) =>
          (tab === "all" || t.status === tab) &&
          (propertyFilter === "all" || t.propertyId === propertyFilter) &&
          matchesQuery(query, t.name, t.email, t.phone, propertyTitleById[t.propertyId]),
      ),
    [tenants, tab, propertyFilter, query, propertyTitleById],
  );

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm, status: "pending" });
    setDial(DEFAULT_COUNTRY.dial);
    setFormErrors({});
    setDialogOpen(true);
  };

  const openEdit = (tenant: Tenant) => {
    const phone = parsePhone(tenant.phone ?? "");
    setEditing(tenant);
    setDial(phone?.country.dial ?? DEFAULT_COUNTRY.dial);
    setForm({
      name: tenant.name,
      email: tenant.email ?? "",
      phone: phone?.national ?? "",
      propertyId: tenant.propertyId ?? "",
      type: tenant.type ?? "residential",
      status: tenant.status,
      notes: tenant.notes ?? "",
      noAccount: tenant.noAccount === true,
    });
    setFormErrors({});
    setDialogOpen(true);
  };

  const validate = (): boolean => {
    const next: { name?: string; email?: string; phone?: string; propertyId?: string } = {};
    const email = form.email.trim();
    const nationalPhone = form.phone.trim();
    const phone = nationalPhone ? toE164(dial, nationalPhone) : "";
    if (!form.name.trim()) next.name = "Name is required";
    if (!email && !phone && !form.noAccount) {
      next.email = "Provide an email or phone";
    } else if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      next.email = "Enter a valid email";
    }
    if (nationalPhone && !isValidMobile(phone)) {
      next.phone = "Enter a valid phone number";
    }
    if (!form.propertyId) next.propertyId = "Select a property";
    setFormErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async () => {
    if (!validate()) return;
    const email = form.email.trim().toLowerCase() || undefined;
    const phone = form.phone.trim() ? toE164(dial, form.phone) : undefined;
    const input: TenantInput = {
      name: form.name.trim(),
      email,
      phone,
      propertyId: form.propertyId,
      type: form.type,
      notes: form.notes.trim() || undefined,
    };
    const name = input.name;
    try {
      if (editing) {
        await updateTenant(editing._id, {
          ...input,
          email: email ?? "",
          phone: phone ?? "",
          ...(canSetStatus ? { status: form.status } : {}),
        });
        toast.success(t("Tenant updated"), { description: t("{name} was saved.", { name }) });
      } else {
        const result = await createTenant({
          ...input,
          ...(form.noAccount ? { noAccount: true } : {}),
          ...(canSetStatus ? { status: form.status } : {}),
        });
        if (result?.temporaryPassword) {
          setCredentials({ phone: phone ?? "", password: result.temporaryPassword });
        }
        toast.success(t("Tenant added"), {
          description: result?.invitationSent
            ? t(
                "{name} has an account: they were sent an invitation and become the tenant when they accept.",
                { name },
              )
            : t("{name} was added.", { name }),
        });
      }
      setDialogOpen(false);
      refetch();
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Something went wrong");
      toast.error(t(editing ? "Could not update tenant" : "Could not add tenant"), {
        description: t(message),
      });
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await deleteTenant(deleting._id);
      toast.success(t("Tenant removed"), {
        description: t("{name} was removed.", { name: deleting.name }),
      });
      setDeleting(null);
      refetch();
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Failed to delete tenant");
      toast.error(t("Could not remove tenant"), { description: t(message) });
    }
  };

  const openAssign = (tenant: Tenant) => {
    setAssignUnitId("");
    setAssigning(tenant);
  };

  const handleAssign = async () => {
    if (!assigning || !assignUnitId) return;
    try {
      await assignUnit(assigning._id, assignUnitId);
      const unit = vacantUnits.find((u) => u._id === assignUnitId);
      toast.success(t("Unit assigned"), {
        description: t("{name} was moved into {unit}.", {
          name: assigning.name,
          unit: unit?.name ?? "",
        }),
      });
      setAssigning(null);
      setAssignUnitId("");
      refetch();
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Failed to assign unit");
      toast.error(t("Could not assign unit"), { description: t(message) });
    }
  };

  const handleVacate = async () => {
    if (!vacating) return;
    try {
      await vacateUnit(vacating._id);
      toast.success(t("Unit vacated"), {
        description: t("{name} was unassigned from their unit.", { name: vacating.name }),
      });
      setVacating(null);
      refetch();
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Failed to vacate unit");
      toast.error(t("Could not vacate unit"), { description: t(message) });
    }
  };

  // No access to tenants (e.g. a caretaker without "Manage tenants"): a calm notice only.
  if (isAccessNotice(error)) {
    return (
      <DashboardShell
        roleName={roleName}
        nav={nav}
        title={t("Tenants")}
        subtitle="Manage the tenants across your properties."
      >
        <LoadError message={error} />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell
      roleName={roleName}
      nav={nav}
      title={t("Tenants")}
      subtitle="Manage the tenants across your properties."
    >
      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <StatCard label="Total tenants" value={loading ? "…" : counts.all} icon={Users} />
        <StatCard label="Active" value={loading ? "…" : counts.active} icon={CheckCircle2} />
        <StatCard label="Pending" value={loading ? "…" : counts.pending} icon={Clock} />
        <StatCard
          label="Without a unit"
          value={loading ? "…" : tenants.filter((t) => !t.unit).length}
          icon={DoorOpen}
          hint="Not assigned yet"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <Tabs value={tab} onValueChange={(v) => setTab(v as StatusFilter)}>
          <TabsList>
            {(["all", "pending", "active", "rejected"] as const).map((t) => (
              <TabsTrigger key={t} value={t} className="capitalize">
                <T>{t}</T>
                <span className="ml-1.5 text-xs text-muted-foreground">{counts[t]}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={t("Search tenants…")}
            className="w-full sm:w-56"
          />
          <Select value={propertyFilter} onValueChange={setPropertyFilter}>
            <SelectTrigger className="w-full min-w-0 flex-1 sm:w-56 sm:flex-none">
              <SelectValue placeholder={t("All properties")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                <T>{"All properties"}</T>
              </SelectItem>
              {propertyOptions.map((p) => (
                <SelectItem key={p._id} value={p._id}>
                  {p.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button className="rounded-full" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            <T>{"Add tenant"}</T>
          </Button>
        </div>
      </div>

      <div className="mt-6">
        {loading ? (
          <p className="text-muted-foreground">
            <T>{"Loading tenants…"}</T>
          </p>
        ) : error ? (
          <LoadError message={error} />
        ) : visible.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
            <Users className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 font-display text-xl">
              <T>{"No tenants in this view"}</T>
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              <T>{"Adjust the filters or add a tenant to get started."}</T>
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <T>{"Tenant"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Email"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Property"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Unit"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Requested"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Status"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Joined"}</T>
                  </TableHead>
                  <TableHead className="text-right">
                    <T>{"Actions"}</T>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((t) => {
                  const propertyTitle =
                    properties.find((p) => p._id === t.propertyId)?.title ?? t.propertyId;
                  return (
                    <TableRow key={t._id}>
                      <TableCell className="font-medium">
                        <TitleCell
                          detail={{
                            title: t.name,
                            subtitle: t.type ?? "residential",
                            fields: [
                              { label: "Email", value: t.email ?? "" },
                              { label: "Phone", value: t.phone ?? "" },
                              { label: "Property", value: propertyTitle },
                              {
                                label: "Unit",
                                value: t.unit ? `${t.unit.name} · ${t.unit.blockName}` : "",
                              },
                              {
                                label: "Requested unit",
                                value: t.requestedUnit
                                  ? `${t.requestedUnit.name} · ${t.requestedUnit.blockName}`
                                  : "",
                              },
                            ],
                          }}
                        >
                          {t.name}
                        </TitleCell>
                        <div className="mt-0.5">
                          <Badge
                            variant="outline"
                            className="text-[10px] font-normal capitalize px-1.5 py-0 text-muted-foreground"
                          >
                            <T>{t.type ?? "residential"}</T>
                          </Badge>
                          {t.noAccount && (
                            <Badge
                              variant="outline"
                              className="ml-1 px-1.5 py-0 text-[10px] font-normal text-muted-foreground"
                            >
                              <T>{t.invitedAt ? "Invited" : "No account"}</T>
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {t.email ?? t.phone ?? "—"}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{propertyTitle}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {t.unit ? `${t.unit.name} · ${t.unit.blockName}` : "—"}
                      </TableCell>
                      <TableCell>
                        {t.requestedUnit ? (
                          <Badge
                            variant="outline"
                            className="gap-1 font-normal text-muted-foreground"
                          >
                            <DoorOpen className="h-3 w-3" />
                            {t.requestedUnit.name} · {t.requestedUnit.blockName}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge className={`${statusClass[t.status]} capitalize hover:opacity-100`}>
                          <T>{t.status ?? ""}</T>
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {formatDate(t.joinedAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          {canAssignUnits && !t.unit && (
                            <Button size="sm" variant="outline" onClick={() => openAssign(t)}>
                              <T>{"Assign unit"}</T>
                            </Button>
                          )}
                          {canAssignUnits && t.unit && (
                            <Button size="sm" variant="outline" onClick={() => setVacating(t)}>
                              <T>{"Vacate"}</T>
                            </Button>
                          )}
                          {t.noAccount && (
                            <Button size="sm" variant="outline" onClick={() => setInviting(t)}>
                              <T>{t.invitedAt ? "Invite again" : "Invite"}</T>
                            </Button>
                          )}
                          {t.unit && (
                            <Button size="sm" variant="outline" onClick={() => setLeaseFor(t)}>
                              <T>{"Lease"}</T>
                            </Button>
                          )}
                          <Button size="sm" variant="outline" onClick={() => setDepositFor(t)}>
                            <T>{"Deposit"}</T>
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setCrediting(t)}>
                            <T>{"Credit"}</T>
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => openEdit(t)}>
                            <T>{"Edit"}</T>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            onClick={() => setDeleting(t)}
                          >
                            <T>{"Remove"}</T>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={(next) => {
          if (!pending) setDialogOpen(next);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{editing ? "Edit tenant" : "Add tenant"}</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                {editing
                  ? "Update the details of this tenant."
                  : "Register a new tenant on one of your properties."}
              </T>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="tenant-name">
                <T>{"Name"}</T>
              </Label>
              <Input
                id="tenant-name"
                placeholder={t("e.g. Amina Otieno")}
                value={form.name}
                maxLength={120}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
              {formErrors.name && (
                <p className="text-xs text-destructive">
                  <T>{formErrors.name}</T>
                </p>
              )}
            </div>
            {!editing && (
              <div className="flex items-start justify-between gap-4 rounded-xl border border-border p-3">
                <div className="min-w-0">
                  <Label htmlFor="tenant-no-account">
                    <T>{"Doesn't use the platform"}</T>
                  </Label>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <T>
                      {
                        "No account is made and nothing is sent. Your team records their unit, lease and payments. You can invite them later."
                      }
                    </T>
                  </p>
                </div>
                <Switch
                  id="tenant-no-account"
                  checked={form.noAccount}
                  onCheckedChange={(checked) => setForm({ ...form, noAccount: checked })}
                />
              </div>
            )}
            <div className="space-y-2">
              <Label>
                <T>{form.noAccount ? "Email or phone (optional)" : "Email or phone"}</T>
              </Label>
              <p className="text-xs text-muted-foreground">
                <T>
                  {form.noAccount
                    ? editing
                      ? "This tenant has no account. Use Invite to give them one."
                      : "Only for your records. Nothing is sent to them."
                    : "Provide at least one. A phone-only tenant gets a temporary password you can share."}
                </T>
              </p>
              <div className="grid grid-cols-1 gap-4">
                <div className="min-w-0 space-y-2">
                  <Input
                    aria-label={t("Email")}
                    type="email"
                    placeholder={t("you@example.com")}
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                  {formErrors.email && (
                    <p className="text-xs text-destructive">
                      <T>{formErrors.email}</T>
                    </p>
                  )}
                </div>
                <div className="min-w-0 space-y-2">
                  <div className="flex min-w-0 gap-2">
                    <CountryCodeSelect value={dial} onChange={setDial} />
                    <Input
                      aria-label={t("Phone")}
                      id="tenant-phone"
                      inputMode="tel"
                      placeholder="712 345 678"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    />
                  </div>
                  {formErrors.phone && (
                    <p className="text-xs text-destructive">
                      <T>{formErrors.phone}</T>
                    </p>
                  )}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>
                  <T>{"Property"}</T>
                </Label>
                <Select
                  value={form.propertyId}
                  onValueChange={(v) => setForm({ ...form, propertyId: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("Select property")} />
                  </SelectTrigger>
                  <SelectContent>
                    {propertyOptions.map((p) => (
                      <SelectItem key={p._id} value={p._id}>
                        {p.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {formErrors.propertyId && (
                  <p className="text-xs text-destructive">
                    <T>{formErrors.propertyId}</T>
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label>
                  <T>{"Tenant Type"}</T>
                </Label>
                <Select
                  value={form.type}
                  onValueChange={(v) => setForm({ ...form, type: v as TenantType })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("Select type")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="residential">
                      <T>{"Residential"}</T>
                    </SelectItem>
                    <SelectItem value="commercial">
                      <T>{"Commercial"}</T>
                    </SelectItem>
                    <SelectItem value="owning">
                      <T>{"Owning"}</T>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {canSetStatus && (
              <div className="space-y-2">
                <Label>
                  <T>{"Status"}</T>
                </Label>
                <Select
                  value={form.status}
                  onValueChange={(v) => setForm({ ...form, status: v as TenantStatus })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pending">
                      <T>{"Pending"}</T>
                    </SelectItem>
                    <SelectItem value="active">
                      <T>{"Active"}</T>
                    </SelectItem>
                    <SelectItem value="rejected">
                      <T>{"Rejected"}</T>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="tenant-notes">
                <T>{"Notes"}</T>
              </Label>
              <Textarea
                id="tenant-notes"
                rows={2}
                placeholder={t("Optional notes about this tenant…")}
                value={form.notes}
                maxLength={2000}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-full"
              disabled={pending}
              onClick={() => setDialogOpen(false)}
            >
              <T>{"Cancel"}</T>
            </Button>
            <Button className="rounded-full" disabled={pending} onClick={handleSubmit}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              <T>{editing ? "Save changes" : "Add tenant"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={credentials !== null}
        onOpenChange={(next) => {
          if (!next) setCredentials(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Temporary password"}</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                {
                  "Share these sign-in details with the tenant once. The password cannot be shown again."
                }
              </T>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4 text-sm">
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                <T>{"Phone"}</T>
              </p>
              <p className="font-medium">{formatPhone(credentials?.phone ?? "")}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                <T>{"Password"}</T>
              </p>
              <p className="break-all font-mono">{credentials?.password}</p>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-full"
              onClick={() => {
                if (!credentials) return;
                void navigator.clipboard?.writeText(credentials.password);
                toast.success(t("Password copied"));
              }}
            >
              <Copy className="h-4 w-4" />
              <T>{"Copy password"}</T>
            </Button>
            <Button className="rounded-full" onClick={() => setCredentials(null)}>
              <T>{"Done"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!pending && !next) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleting?.name
                ? t("Remove {name}?", { name: deleting.name })
                : t("Remove this tenant?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>{"This permanently removes the tenant from your records."}</T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>
              <T>{"Cancel"}</T>
            </AlertDialogCancel>
            <Button variant="destructive" disabled={pending} onClick={handleDelete}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              <T>{"Remove tenant"}</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={assigning !== null}
        onOpenChange={(next) => {
          if (!pending) {
            setAssigning(next ? assigning : null);
            if (!next) setAssignUnitId("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"Assign a unit"}</T>
            </DialogTitle>
            <DialogDescription>
              {assigning
                ? t("Move {name} into a vacant unit at their property.", { name: assigning.name })
                : t("Select a vacant unit.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>
              <T>{"Vacant unit"}</T>
            </Label>
            {unitsLoading ? (
              <p className="text-sm text-muted-foreground">
                <T>{"Loading vacant units…"}</T>
              </p>
            ) : unitsError ? (
              <p className="text-sm text-destructive">{unitsError}</p>
            ) : vacantUnits.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                <T>
                  {"No vacant units at this property. Add units to the property structure first."}
                </T>
              </p>
            ) : (
              <Select value={assignUnitId} onValueChange={setAssignUnitId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t("Choose a unit")} />
                </SelectTrigger>
                <SelectContent>
                  {vacantUnits.map((u) => (
                    <SelectItem key={u._id} value={u._id}>
                      {u.name} · {u.blockName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              className="rounded-full"
              disabled={pending}
              onClick={() => {
                setAssigning(null);
                setAssignUnitId("");
              }}
            >
              <T>{"Cancel"}</T>
            </Button>
            <Button
              className="rounded-full"
              disabled={pending || !assignUnitId}
              onClick={handleAssign}
            >
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              <T>{"Assign unit"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={vacating !== null}
        onOpenChange={(next) => {
          if (!pending && !next) setVacating(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Vacate {unit} for {name}?", {
                unit: vacating?.unit?.name ?? t("this unit"),
                name: vacating?.name ?? t("this tenant"),
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>
                {
                  "This frees the unit and ends the tenant's active lease. The tenant record is kept."
                }
              </T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>
              <T>{"Cancel"}</T>
            </AlertDialogCancel>
            <Button variant="destructive" disabled={pending} onClick={handleVacate}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              <T>{"Vacate unit"}</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {depositFor && (
        <TenantDepositDialog tenant={depositFor} onClose={() => setDepositFor(null)} />
      )}
      {leaseFor && <TenantLeaseDialog tenant={leaseFor} onClose={() => setLeaseFor(null)} />}
      {crediting && <TenantCreditDialog tenant={crediting} onClose={() => setCrediting(null)} />}
      <InviteTenantDialog
        tenant={inviting}
        onClose={() => setInviting(null)}
        onInvited={({ phone, temporaryPassword }) => {
          setInviting(null);
          if (temporaryPassword)
            setCredentials({ phone: phone ?? "", password: temporaryPassword });
          refetch();
        }}
      />
    </DashboardShell>
  );
};
