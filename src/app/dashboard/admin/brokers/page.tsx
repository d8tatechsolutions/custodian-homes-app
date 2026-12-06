"use client";

import { Check, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { AttributionsPanel } from "@/components/brokers/AttributionsPanel";
import { BrokerAgreementsPanel } from "@/components/brokers/BrokerAgreementsPanel";
import { OwnerBrokerRequestsSection } from "@/components/brokers/OwnerBrokerRequestsSection";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { adminNav as nav } from "@/config/dashboardNav";
import { useAuth } from "@/hooks/use-auth";
import { useProperties } from "@/hooks/use-properties";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface BrokerRow {
  _id: string;
  userId: string;
  agencyName?: string;
  licenseNumber?: string;
  email?: string;
  phone?: string;
  status: string;
}
interface AuthorizationRow {
  _id: string;
  brokerId: string;
  propertyId: string;
  scopeType: string;
  scopeId: string;
  status: string;
  grantedAt: string;
}

const errorText = (err: unknown, fallback: string) =>
  isUserFacingError(err) ? err.message : fallback;

export default function AdminBrokersPage() {
  const t = useT();
  const { user } = useAuth();
  const { properties } = useProperties();
  const [brokers, setBrokers] = useState<BrokerRow[]>([]);
  const [authorizations, setAuthorizations] = useState<AuthorizationRow[]>([]);

  // New Authorization dialog state
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [selectedBrokerId, setSelectedBrokerId] = useState("");
  const [selectedPropertyId, setSelectedPropertyId] = useState("");
  const [scopeType, setScopeType] = useState<"property" | "unit">("property");
  const [scopeId, setScopeId] = useState("");
  const [commissionBasis, setCommissionBasis] = useState<
    "first_month_rent" | "percentage_of_rent" | "fixed"
  >("first_month_rent");
  // First-month agreements start at 100% (the whole first month); the owner can change it.
  const [rateBps, setRateBps] = useState(10000);
  const [fixedAmount, setFixedAmount] = useState(10000);
  const [submittingAuth, setSubmittingAuth] = useState(false);
  // Bumped after authorizing a broker, so the agreements tab shows the new agreement.
  const [agreementsKey, setAgreementsKey] = useState(0);

  const fetchBrokersAndAuths = useCallback(async () => {
    try {
      const [brokersRes, authsRes] = await Promise.all([
        fetch("/api/v1/brokers"),
        fetch("/api/v1/brokers/authorizations"),
      ]);

      if (brokersRes.ok) {
        const data = await brokersRes.json();
        setBrokers(data.brokers || []);
      }
      if (authsRes.ok) {
        const data = await authsRes.json();
        setAuthorizations(data.authorizations || []);
      }
    } catch (err) {
      console.error(err);
      toast.error(t("Failed to load broker data"));
    }
  }, [t]);

  useEffect(() => {
    fetchBrokersAndAuths();
  }, [fetchBrokersAndAuths]);

  const handleVerifyDecision = async (
    brokerProfileId: string,
    decision: "verified" | "rejected" | "suspended",
  ) => {
    try {
      const res = await fetch(`/api/v1/brokers/${brokerProfileId}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, notes: `Admin decision: ${decision}` }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to update verification");
      }

      toast.success(
        decision === "verified"
          ? t("Broker verified")
          : decision === "rejected"
            ? t("Broker rejected")
            : t("Broker suspended"),
      );
      fetchBrokersAndAuths();
    } catch (err) {
      toast.error(errorText(err, t("Action failed")));
    }
  };

  const handleGrantAuthorization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBrokerId || !selectedPropertyId) {
      toast.error(t("Please select a broker and property"));
      return;
    }

    const effectiveScopeId = scopeType === "property" ? selectedPropertyId : scopeId;
    if (!effectiveScopeId) {
      toast.error(t("Scope ID is required"));
      return;
    }
    // Commission is rate × rent: a 0% rate pays the broker nothing (decision 2026-11-30).
    if (commissionBasis !== "fixed" && !(rateBps >= 100 && rateBps <= 10000)) {
      toast.error(t("Enter a commission rate between 1% and 100%"));
      return;
    }
    if (commissionBasis === "fixed" && !(fixedAmount > 0)) {
      toast.error(t("Enter a fixed commission amount above 0"));
      return;
    }

    try {
      setSubmittingAuth(true);

      // 1. Create authorization
      const authRes = await fetch("/api/v1/brokers/authorizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brokerId: selectedBrokerId,
          scopeType,
          scopeId: effectiveScopeId,
          propertyId: selectedPropertyId,
        }),
      });

      if (!authRes.ok) {
        const data = await authRes.json();
        throw new Error(data.error || "Failed to grant authorization");
      }

      // 2. Create commission agreement
      const agrRes = await fetch("/api/v1/brokers/agreements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brokerId: selectedBrokerId,
          scopeType,
          scopeId: effectiveScopeId,
          propertyId: selectedPropertyId,
          basis: commissionBasis,
          rateBps: commissionBasis === "fixed" ? 0 : rateBps,
          fixedAmountMinor: commissionBasis === "fixed" ? fixedAmount * 100 : 0,
          autoActivate: true,
        }),
      });

      if (!agrRes.ok) {
        const data = await agrRes.json();
        throw new Error(data.error || "Failed to create commission agreement");
      }

      toast.success(t("Broker authorized and commission terms assigned"));
      setAuthDialogOpen(false);
      fetchBrokersAndAuths();
      setAgreementsKey((k) => k + 1);
    } catch (err) {
      toast.error(errorText(err, t("Failed to complete authorization")));
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleRevokeAuth = async (authId: string) => {
    if (!confirm(t("Are you sure you want to revoke this broker authorization?"))) {
      return;
    }

    try {
      const res = await fetch(`/api/v1/brokers/authorizations/${authId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "revoked", reason: "Revoked by admin" }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to revoke authorization");
      }

      toast.success(t("Authorization revoked"));
      fetchBrokersAndAuths();
    } catch (err) {
      toast.error(errorText(err, t("Failed to revoke")));
    }
  };

  const verifiedBrokers = brokers.filter((b) => b.status === "verified");
  const brokerName = (userId: string) => {
    const b = brokers.find((x) => x.userId === userId);
    return b?.agencyName?.trim() || b?.email || "A broker";
  };
  const propertyTitle = (id: string) => properties.find((p) => p._id === id)?.title ?? "A property";

  return (
    <DashboardShell
      roleName="Owner"
      nav={nav}
      title={t("Broker Management")}
      subtitle="Verify broker profiles, grant property/unit distribution authorizations, and establish commission agreements."
    >
      <div className="space-y-6">
        {user ? <OwnerBrokerRequestsSection currentUserId={user.id} /> : null}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-semibold">
              <T>{"Broker Network & Authorizations"}</T>
            </h2>
            <p className="text-sm text-muted-foreground">
              <T>
                {
                  "Authorize external verified brokers to source tenants without granting internal tenant or accounting access."
                }
              </T>
            </p>
          </div>

          <Dialog open={authDialogOpen} onOpenChange={setAuthDialogOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-2 h-4 w-4" /> <T>{"Authorize Broker"}</T>
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>
                  <T>{"Authorize Broker for Property or Unit"}</T>
                </DialogTitle>
                <DialogDescription>
                  <T>
                    {
                      "Grant a verified broker rights to distribute your listing and set commission terms."
                    }
                  </T>
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={handleGrantAuthorization} className="space-y-4 py-2">
                <div className="space-y-2">
                  <Label htmlFor="brokerSelect">
                    <T>{"Select Verified Broker"}</T>
                  </Label>
                  <select
                    id="brokerSelect"
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={selectedBrokerId}
                    onChange={(e) => setSelectedBrokerId(e.target.value)}
                    required
                  >
                    <option value="">{t("Choose a broker")}</option>
                    {verifiedBrokers.map((b) => (
                      <option key={b.userId} value={b.userId}>
                        {b.agencyName ? `${b.agencyName} (${b.phone})` : b.phone}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="propertySelect">
                    <T>{"Property"}</T>
                  </Label>
                  <select
                    id="propertySelect"
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={selectedPropertyId}
                    onChange={(e) => {
                      setSelectedPropertyId(e.target.value);
                      if (scopeType === "property") {
                        setScopeId(e.target.value);
                      }
                    }}
                    required
                  >
                    <option value="">{t("Choose a property")}</option>
                    {properties.map((p) => (
                      <option key={p._id} value={p._id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="scopeTypeSelect">
                      <T>{"Scope Type"}</T>
                    </Label>
                    <select
                      id="scopeTypeSelect"
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      value={scopeType}
                      onChange={(e) => setScopeType(e.target.value as "property" | "unit")}
                    >
                      <option value="property">{t("Entire property")}</option>
                      <option value="unit">{t("Specific unit ID")}</option>
                    </select>
                  </div>

                  {scopeType === "unit" && (
                    <div className="space-y-2">
                      <Label htmlFor="unitIdInput">
                        <T>{"Unit ID"}</T>
                      </Label>
                      <Input
                        id="unitIdInput"
                        placeholder={t("e.g. unit-123")}
                        value={scopeId}
                        onChange={(e) => setScopeId(e.target.value)}
                        required
                      />
                    </div>
                  )}
                </div>

                <div className="border-t border-border pt-3">
                  <h4 className="text-sm font-semibold mb-2">
                    <T>{"Commission Terms"}</T>
                  </h4>
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <Label htmlFor="basisSelect">
                        <T>{"Commission Basis"}</T>
                      </Label>
                      <select
                        id="basisSelect"
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        value={commissionBasis}
                        onChange={(e) => {
                          const next = e.target.value as
                            | "first_month_rent"
                            | "percentage_of_rent"
                            | "fixed";
                          setCommissionBasis(next);
                          // Sensible starting rates: the whole first month, or 10% of rent.
                          if (next === "first_month_rent") setRateBps(10000);
                          if (next === "percentage_of_rent") setRateBps(1000);
                        }}
                      >
                        <option value="first_month_rent">
                          {t("Share of the first month's rent")}
                        </option>
                        <option value="percentage_of_rent">
                          {t("Percentage of collected rent")}
                        </option>
                        <option value="fixed">{t("Fixed one-off amount")}</option>
                      </select>
                    </div>

                    {commissionBasis !== "fixed" && (
                      <div className="space-y-2">
                        <Label htmlFor="rateInput">
                          <T>
                            {commissionBasis === "first_month_rent"
                              ? "% of the first month's rent"
                              : "% of rent collected"}
                          </T>
                        </Label>
                        <Input
                          id="rateInput"
                          type="number"
                          min="1"
                          max="100"
                          value={rateBps / 100}
                          onChange={(e) => setRateBps(Number(e.target.value) * 100)}
                        />
                      </div>
                    )}

                    {commissionBasis === "fixed" && (
                      <div className="space-y-2">
                        <Label htmlFor="fixedAmountInput">
                          <T>{"Amount (KES)"}</T>
                        </Label>
                        <Input
                          id="fixedAmountInput"
                          type="number"
                          min="0"
                          value={fixedAmount}
                          onChange={(e) => setFixedAmount(Number(e.target.value))}
                        />
                      </div>
                    )}
                  </div>
                </div>

                <DialogFooter className="mt-4">
                  <Button type="button" variant="outline" onClick={() => setAuthDialogOpen(false)}>
                    <T>{"Cancel"}</T>
                  </Button>
                  <Button type="submit" disabled={submittingAuth}>
                    <T>{submittingAuth ? "Authorizing..." : "Confirm Authorization"}</T>
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <Tabs defaultValue="authorizations" className="w-full">
          <TabsList className="h-auto flex-wrap">
            <TabsTrigger value="authorizations">
              <T>{"Active Authorizations"}</T>
            </TabsTrigger>
            <TabsTrigger value="agreements">
              <T>{"Commission agreements"}</T>
            </TabsTrigger>
            <TabsTrigger value="attributions">
              <T>{"Attributions"}</T>
            </TabsTrigger>
            <TabsTrigger value="brokers">
              <T>{"Registered Brokers"}</T>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="agreements" className="mt-6">
            <BrokerAgreementsPanel
              brokerName={brokerName}
              propertyTitle={propertyTitle}
              refreshKey={agreementsKey}
            />
          </TabsContent>

          <TabsContent value="attributions" className="mt-6">
            <AttributionsPanel />
          </TabsContent>

          <TabsContent value="authorizations" className="mt-6">
            <div className="rounded-xl border border-border bg-card">
              <div className="border-b border-border p-4">
                <h3 className="font-semibold">
                  <T>{"Granted Distribution Authorizations"}</T>
                </h3>
                <p className="text-xs text-muted-foreground">
                  <T>{"Active broker access to distribute listings on your properties."}</T>
                </p>
              </div>

              {authorizations.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  <T>{'No authorizations granted yet. Use the "Authorize Broker" button above.'}</T>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        <T>{"Broker"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Property"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Applies to"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Granted"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Status"}</T>
                      </TableHead>
                      <TableHead className="text-right">
                        <T>{"Action"}</T>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {authorizations.map((a) => (
                      <TableRow key={a._id}>
                        <TableCell className="font-medium">{brokerName(a.brokerId)}</TableCell>
                        <TableCell>{propertyTitle(a.propertyId)}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          <T>
                            {a.scopeType === "unit"
                              ? "One unit"
                              : a.scopeType === "block"
                                ? "One block"
                                : "Whole property"}
                          </T>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {formatDate(a.grantedAt)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              a.status === "active"
                                ? "whitespace-nowrap border-success/40 bg-success/10 text-success"
                                : "whitespace-nowrap text-muted-foreground"
                            }
                          >
                            {a.status === "active"
                              ? "Active"
                              : a.status === "revoked"
                                ? "Revoked"
                                : a.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {a.status === "active" && (
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => handleRevokeAuth(a._id)}
                            >
                              <T>{"Revoke"}</T>
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </TabsContent>

          <TabsContent value="brokers" className="mt-6">
            <div className="rounded-xl border border-border bg-card">
              <div className="border-b border-border p-4">
                <h3 className="font-semibold">
                  <T>{"Broker Network Directory"}</T>
                </h3>
                <p className="text-xs text-muted-foreground">
                  <T>{"Registered broker profiles across the platform."}</T>
                </p>
              </div>

              {brokers.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  <T>{"No brokers registered yet."}</T>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        <T>{"Agency / Name"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"License #"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Contact"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Status"}</T>
                      </TableHead>
                      {user?.role === "system-admin" && (
                        <TableHead className="text-right">
                          <T>{"Admin Action"}</T>
                        </TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {brokers.map((b) => (
                      <TableRow key={b._id}>
                        <TableCell className="font-medium">
                          {b.agencyName || "Independent Broker"}
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {b.licenseNumber || "N/A"}
                        </TableCell>
                        <TableCell>
                          <span className="block text-sm">{b.phone}</span>
                          <span className="text-xs text-muted-foreground">{b.email}</span>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              b.status === "verified"
                                ? "default"
                                : b.status === "pending"
                                  ? "outline"
                                  : "destructive"
                            }
                          >
                            <T>{b.status ?? ""}</T>
                          </Badge>
                        </TableCell>
                        {user?.role === "system-admin" && (
                          <TableCell className="text-right">
                            {b.status === "pending" && (
                              <div className="flex justify-end gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 text-emerald-600 border-emerald-600"
                                  onClick={() => handleVerifyDecision(b._id, "verified")}
                                >
                                  <Check className="h-3.5 w-3.5 mr-1" /> <T>{"Verify"}</T>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  className="h-8"
                                  onClick={() => handleVerifyDecision(b._id, "rejected")}
                                >
                                  <X className="h-3.5 w-3.5 mr-1" /> <T>{"Reject"}</T>
                                </Button>
                              </div>
                            )}
                            {b.status === "verified" && (
                              <Button
                                size="sm"
                                variant="destructive"
                                className="h-8"
                                onClick={() => handleVerifyDecision(b._id, "suspended")}
                              >
                                <T>{"Suspend"}</T>
                              </Button>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </DashboardShell>
  );
}
