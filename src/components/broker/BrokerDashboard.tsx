"use client";

import { Check, Copy, ExternalLink, Shield } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { BrokerEnquiriesPanel } from "@/components/brokers/BrokerEnquiriesPanel";
import { BrokerFindListings } from "@/components/brokers/BrokerFindListings";
import { BrokerOwnListingsPanel } from "@/components/brokers/BrokerOwnListingsPanel";
import { BrokerRequestsPanel } from "@/components/brokers/BrokerRequestsPanel";
import { describeTerms, type StoredTerms } from "@/components/brokers/CommissionTermsFields";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { BrokerSalesPanel } from "@/components/sales/BrokerSalesPanel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { brokerNav as nav } from "@/config/dashboardNav";
import { useAuth } from "@/hooks/use-auth";
import { useBrokerBids } from "@/hooks/use-broker-bids";
import { useReleaseFlags } from "@/hooks/use-fx";
import { formatMoney, formatTotals, sumByCurrency } from "@/lib/currency";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

const LINKABLE_TABS = new Set(["requests", "own", "enquiries", "find", "sales"]);

/** The broker API responses, as far as this dashboard reads them. */
interface BrokerProfileView {
  agencyName?: string;
  licenseNumber?: string;
  email?: string;
  phone?: string;
  status?: string;
  defaultCommission?: StoredTerms | null;
  payoutMethod?: { payoutType?: "mpesa" | "bank" | "none"; accountNumber?: string };
}
interface BrokerListingView {
  id: string;
  headline: string;
  askingRent: number;
  serviceCharge: number;
  currency?: string;
  property: { title: string };
  unit: { unitNumber: string; beds: number };
  published: boolean;
  shareCode: string | null;
  shareUrl: string | null;
}
interface AuthorizationView {
  _id: string;
  scopeType: string;
  scopeId: string;
  propertyId: string;
  propertyTitle?: string;
  status: string;
  grantedAt: string;
}
interface AgreementView {
  _id: string;
  scopeType: string;
  scopeId: string;
  propertyTitle?: string;
  currency?: string;
  basis: string;
  rateBps: number;
  fixedAmountMinor: number;
  status: string;
}
interface ProspectView {
  id: string;
  referenceCode: string;
  unitHeadline: string;
  appliedAt: string;
  status: string;
}
interface CommissionView {
  _id: string;
  currency?: string;
  invoiceId: string;
  kind: string;
  grossMinor: number;
  taxMinor: number;
  netMinor: number;
  status: string;
  ownerPaidReference?: string;
  brokerConfirmedAt?: string | null;
}

const scopeLabel = (scopeType: string) =>
  scopeType === "unit" ? "One unit" : scopeType === "block" ? "One block" : "Whole property";

const errorText = (err: unknown, fallback: string) =>
  isUserFacingError(err) ? err.message : fallback;

export function BrokerDashboard({ initialTab }: { initialTab?: string }) {
  const t = useT();
  const { user } = useAuth();
  const [profile, setProfile] = useState<BrokerProfileView | null>(null);
  const [listings, setListings] = useState<BrokerListingView[]>([]);
  const [authorizations, setAuthorizations] = useState<AuthorizationView[]>([]);
  const [agreements, setAgreements] = useState<AgreementView[]>([]);
  const [prospects, setProspects] = useState<ProspectView[]>([]);
  const [commissions, setCommissions] = useState<CommissionView[]>([]);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [tab, setTab] = useState(initialTab ?? "listings");
  const { flags } = useReleaseFlags();
  const { bids, refetch: refetchBids } = useBrokerBids(flags.brokerBids);
  useEffect(() => {
    // Notification links open a specific tab with `?tab=` (e.g. requests).
    const fromLink = new URLSearchParams(window.location.search).get("tab") ?? "";
    setTab(LINKABLE_TABS.has(fromLink) ? fromLink : (initialTab ?? "listings"));
  }, [initialTab]);

  // Profile form state
  const [agencyName, setAgencyName] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [payoutType, setPayoutType] = useState<"mpesa" | "bank" | "none">("none");
  const [accountNumber, setAccountNumber] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const fetchBrokerData = useCallback(async () => {
    try {
      // Fetch profile
      const profRes = await fetch("/api/v1/brokers/profile");
      // Listings, prospects and commissions are refused (403) until an administrator
      // verifies the profile, so they are only requested once it is verified.
      let verified = false;
      const profData = profRes.ok ? await profRes.json() : null;
      if (profData?.profile) {
        verified = profData.profile?.status === "verified";
        setAgencyName(profData.profile.agencyName || "");
        setLicenseNumber(profData.profile.licenseNumber || "");
        setPhone(profData.profile.phone || "");
        setEmail(profData.profile.email || "");
        setPayoutType(profData.profile.payoutMethod?.payoutType || "none");
        setAccountNumber(profData.profile.payoutMethod?.accountNumber || "");
        setProfile(profData.profile);
      } else if (profRes.ok || profRes.status === 404) {
        // Pre-fill user contact info if profile doesn't exist yet
        if (user) {
          setPhone(user.phone || "");
          setEmail(user.email || "");
        }
      }

      // The rest don't depend on each other: request them together (they used to
      // run one after another). The last three only once the profile is verified.
      const readJson = async (path: string) => {
        const res = await fetch(path);
        return res.ok ? res.json() : null;
      };
      const [authData, agrData, listData, prospectData, commissionData] = await Promise.all([
        readJson("/api/v1/brokers/authorizations"),
        readJson("/api/v1/brokers/agreements"),
        verified ? readJson("/api/v1/brokers/listings") : null,
        verified ? readJson("/api/v1/brokers/prospects") : null,
        verified ? readJson("/api/v1/brokers/commissions") : null,
      ]);
      if (authData) setAuthorizations(authData.authorizations || []);
      if (agrData) setAgreements(agrData.agreements || []);
      if (listData) setListings(listData.listings || []);
      if (prospectData) setProspects(prospectData.prospects || []);
      if (commissionData) setCommissions(commissionData.data || []);
    } catch (err) {
      console.error(err);
      toast.error(t("Failed to load broker information"));
    }
  }, [user, t]);

  useEffect(() => {
    fetchBrokerData();
  }, [fetchBrokerData]);

  useEffect(() => {
    const syncTabFromHash = () => {
      if (window.location.hash === "#commissions") setTab("commissions");
    };
    syncTabFromHash();
    window.addEventListener("hashchange", syncTabFromHash);
    return () => window.removeEventListener("hashchange", syncTabFromHash);
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingProfile(true);
      const res = await fetch("/api/v1/brokers/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agencyName,
          licenseNumber,
          phone,
          email,
          payoutMethod: {
            payoutType,
            accountNumber,
          },
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to save profile");
      }

      const data = await res.json();
      setProfile(data.profile);
      toast.success(t("Profile saved successfully"));
      fetchBrokerData();
    } catch (err) {
      toast.error(errorText(err, t("Failed to update profile")));
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePublish = async (listingId: string) => {
    try {
      const res = await fetch(`/api/v1/brokers/listings/${listingId}/publish`, {
        method: "POST",
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to generate share link");
      }

      toast.success(t("Share link generated!"));
      fetchBrokerData();
    } catch (err) {
      toast.error(errorText(err, t("Failed to generate link")));
    }
  };

  const handleAcceptAgreement = async (agreementId: string) => {
    try {
      const res = await fetch(`/api/v1/brokers/agreements/${agreementId}/accept`, {
        method: "POST",
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to accept agreement");
      }

      toast.success(t("Commission agreement accepted"));
      fetchBrokerData();
    } catch (err) {
      toast.error(errorText(err, t("Failed to accept agreement")));
    }
  };

  const copyToClipboard = (text: string, code: string) => {
    const fullUrl = `${window.location.origin}${text}`;
    navigator.clipboard.writeText(fullUrl);
    setCopiedCode(code);
    toast.success(t("Share link copied to clipboard"));
    setTimeout(() => setCopiedCode(null), 2500);
  };

  const statusBadge = () => {
    if (!profile) {
      return (
        <Badge variant="outline" className="border-amber-500 text-amber-500">
          <T>{"Unregistered"}</T>
        </Badge>
      );
    }
    switch (profile.status) {
      case "verified":
        return (
          <Badge className="bg-emerald-600 text-white hover:bg-emerald-700">
            <Shield className="mr-1 h-3 w-3" /> <T>{"Verified Broker"}</T>
          </Badge>
        );
      case "pending":
        return (
          <Badge variant="outline" className="border-amber-500 text-amber-500">
            <T>{"Pending Verification"}</T>
          </Badge>
        );
      case "suspended":
        return (
          <Badge variant="destructive">
            <T>{"Suspended"}</T>
          </Badge>
        );
      case "rejected":
        return (
          <Badge variant="destructive">
            <T>{"Rejected"}</T>
          </Badge>
        );
      default:
        return (
          <Badge variant="outline">
            <T>{profile.status ?? ""}</T>
          </Badge>
        );
    }
  };

  return (
    <DashboardShell
      roleName="Broker"
      nav={nav}
      title={t("Broker Workspace")}
      subtitle="Manage your authorized distribution, generate tracked share links, and review commission terms."
    >
      <div className="space-y-6">
        {/* Verification Alert / Status Header */}
        <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-semibold">
                {profile?.agencyName || user?.name || "Broker Account"}
              </h2>
              {statusBadge()}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              <T>
                {profile?.status === "verified"
                  ? "You are authorized to distribute properties and earn verified commission."
                  : "Submit or update your profile details for administrator review and verification."}
              </T>
            </p>
          </div>
          {profile?.status === "verified" && (
            <div className="flex items-center gap-4 text-sm">
              <div className="rounded-lg border border-border px-3 py-2 text-center">
                <span className="block font-bold text-foreground">{authorizations.length}</span>
                <span className="text-xs text-muted-foreground">
                  <T>{"Authorizations"}</T>
                </span>
              </div>
              <div className="rounded-lg border border-border px-3 py-2 text-center">
                <span className="block font-bold text-foreground">{listings.length}</span>
                <span className="text-xs text-muted-foreground">
                  <T>{"Active Listings"}</T>
                </span>
              </div>
            </div>
          )}
        </div>

        <Tabs value={tab} onValueChange={setTab} className="w-full">
          <div className="-mx-1 overflow-x-auto px-1 pb-1">
            <TabsList
              className={
                // Phones scroll the tabs sideways; wider screens share the row evenly.
                flags.brokerBids ? "w-max" : "w-full max-w-2xl sm:grid sm:grid-cols-5"
              }
            >
              <TabsTrigger value="listings">
                <T>{"Market Listings"}</T>
              </TabsTrigger>
              {flags.brokerBids ? (
                <TabsTrigger value="find">
                  <T>{"Find listings"}</T>
                </TabsTrigger>
              ) : null}
              {flags.brokerBids ? (
                <TabsTrigger value="requests">
                  <T>{"My requests"}</T>
                  {bids.some((b) => b.awaiting === "broker") ? (
                    <>
                      <span
                        className="ml-1.5 inline-block h-2 w-2 shrink-0 rounded-full bg-primary"
                        aria-hidden="true"
                      />
                      <span className="sr-only">
                        <T>{"(needs your answer)"}</T>
                      </span>
                    </>
                  ) : null}
                </TabsTrigger>
              ) : null}
              {flags.brokerBids ? (
                <TabsTrigger value="own">
                  <T>{"My properties"}</T>
                </TabsTrigger>
              ) : null}
              {flags.brokerBids ? (
                <TabsTrigger value="enquiries">
                  <T>{"Enquiries"}</T>
                </TabsTrigger>
              ) : null}
              {flags.brokerBids ? (
                <TabsTrigger value="sales">
                  <T>{"Homes for sale"}</T>
                </TabsTrigger>
              ) : null}
              <TabsTrigger value="prospects">
                <T>{"Prospects"}</T>
              </TabsTrigger>
              <TabsTrigger value="commissions">
                <T>{"Commissions"}</T>
              </TabsTrigger>
              <TabsTrigger value="authorizations">
                <T>{"Authorizations"}</T>
              </TabsTrigger>
              <TabsTrigger value="profile">
                <T>{"Profile & Terms"}</T>
              </TabsTrigger>
            </TabsList>
          </div>

          {flags.brokerBids ? (
            <>
              <TabsContent value="find" className="mt-6">
                <BrokerFindListings
                  bids={bids}
                  defaultTerms={profile?.defaultCommission}
                  onRequested={() => {
                    refetchBids();
                    setTab("requests");
                  }}
                />
              </TabsContent>
              <TabsContent value="requests" className="mt-6">
                <BrokerRequestsPanel bids={bids} onChanged={refetchBids} />
              </TabsContent>
              <TabsContent value="own" className="mt-6">
                <BrokerOwnListingsPanel />
              </TabsContent>
              <TabsContent value="enquiries" className="mt-6">
                <BrokerEnquiriesPanel />
              </TabsContent>
              <TabsContent value="sales" className="mt-6">
                {tab === "sales" ? <BrokerSalesPanel /> : null}
              </TabsContent>
            </>
          ) : null}

          {/* Listings Tab */}
          <TabsContent value="listings" className="mt-6 space-y-4">
            <div className="rounded-xl border border-border bg-card">
              <div className="border-b border-border p-4">
                <h3 className="font-semibold">
                  <T>{"Distributable Listings"}</T>
                </h3>
                <p className="text-xs text-muted-foreground">
                  <T>
                    {
                      "Listings matching your authorized properties and active commission agreements."
                    }
                  </T>
                </p>
              </div>

              {listings.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  <T>
                    {profile?.status !== "verified"
                      ? "Your broker profile must be verified by an administrator to distribute listings."
                      : authorizations.length === 0
                        ? "No property or unit authorizations assigned yet. Contact the property owner for access."
                        : "No active listings found under your current authorizations."}
                  </T>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>
                          <T>{"Listing"}</T>
                        </TableHead>
                        <TableHead>
                          <T>{"Property / Unit"}</T>
                        </TableHead>
                        <TableHead>
                          <T>{"Asking Rent"}</T>
                        </TableHead>
                        <TableHead>
                          <T>{"Distribution Link"}</T>
                        </TableHead>
                        <TableHead className="text-right">
                          <T>{"Action"}</T>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {listings.map((l) => (
                        <TableRow key={l.id}>
                          <TableCell className="font-medium">{l.headline}</TableCell>
                          <TableCell>
                            <span className="block text-sm">{l.property.title}</span>
                            <span className="text-xs text-muted-foreground">
                              <T>{"Unit"}</T> {l.unit.unitNumber} • {l.unit.beds} <T>{"Bed"}</T>
                            </span>
                          </TableCell>
                          <TableCell>
                            {formatMoney(l.askingRent, l.currency)}
                            {l.serviceCharge > 0 && (
                              <span className="block text-xs text-muted-foreground">
                                + {formatMoney(l.serviceCharge, l.currency)} <T>{"sc"}</T>
                              </span>
                            )}
                          </TableCell>
                          <TableCell>
                            {l.published && l.shareUrl ? (
                              <div className="flex items-center gap-2">
                                <code className="rounded bg-muted px-2 py-0.5 text-xs">
                                  {l.shareCode}
                                </code>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={() =>
                                    copyToClipboard(l.shareUrl ?? "", l.shareCode ?? "")
                                  }
                                >
                                  {copiedCode === l.shareCode ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </Button>
                                <Link
                                  href={l.shareUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={t("Open share link")}
                                  className="text-muted-foreground hover:text-foreground"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </Link>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                <T>{"Not yet distributed"}</T>
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {l.published ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => copyToClipboard(l.shareUrl ?? "", l.shareCode ?? "")}
                              >
                                <T>{"Copy Link"}</T>
                              </Button>
                            ) : (
                              <Button size="sm" onClick={() => handlePublish(l.id)}>
                                <T>{"Get Share Link"}</T>
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </TabsContent>

          {/* Prospects Tab */}
          <TabsContent value="prospects" className="mt-6 space-y-4">
            <div className="rounded-xl border border-border bg-card">
              <div className="border-b border-border p-4">
                <h3 className="font-semibold">
                  <T>{"Attributed Prospects"}</T>
                </h3>
                <p className="text-xs text-muted-foreground">
                  <T>
                    {
                      "Applications that originated from your tracked share links. Tenant contact details are withheld — only reference codes and status are shown."
                    }
                  </T>
                </p>
              </div>

              {prospects.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  <T>
                    {
                      "No prospects yet. Share your listing links to start tracking attributed applications."
                    }
                  </T>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        <T>{"Reference"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Unit"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Applied"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Status"}</T>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {prospects.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-mono text-xs">{p.referenceCode}</TableCell>
                        <TableCell className="font-medium">{p.unitHeadline}</TableCell>
                        <TableCell>{new Date(p.appliedAt).toLocaleDateString()}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="capitalize">
                            <T>{p.status ?? ""}</T>
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </TabsContent>

          {/* Commissions Tab */}
          <TabsContent value="commissions" className="mt-6 space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="text-xs text-muted-foreground">
                  <T>{"Pending / Eligible"}</T>
                </p>
                <p className="mt-1 text-xl font-semibold">
                  {formatTotals(
                    sumByCurrency(
                      commissions.filter((c) => c.status === "pending" || c.status === "eligible"),
                      (c) => (c.netMinor || 0) / 100,
                      (c) => c.currency,
                    ),
                  )}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="text-xs text-muted-foreground">
                  <T>{"Approved for payout"}</T>
                </p>
                <p className="mt-1 text-xl font-semibold">
                  {formatTotals(
                    sumByCurrency(
                      commissions.filter((c) => c.status === "approved"),
                      (c) => (c.netMinor || 0) / 100,
                      (c) => c.currency,
                    ),
                  )}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="text-xs text-muted-foreground">
                  <T>{"Paid to date"}</T>
                </p>
                <p className="mt-1 text-xl font-semibold">
                  {formatTotals(
                    sumByCurrency(
                      commissions.filter((c) => c.status === "paid"),
                      (c) => (c.netMinor || 0) / 100,
                      (c) => c.currency,
                    ),
                  )}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card">
              <div className="border-b border-border p-4">
                <h3 className="font-semibold">
                  <T>{"Commission Accruals"}</T>
                </h3>
                <p className="text-xs text-muted-foreground">
                  <T>
                    {
                      "Commission accrues from collected rent only. Payouts are released after finance approval; tax is withheld at the agreed rate."
                    }
                  </T>
                </p>
              </div>

              {commissions.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  <T>
                    {
                      "No commission accrued yet. Accruals appear after a tenant's rent payment settles on an attributed lease."
                    }
                  </T>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>
                          <T>{"Invoice"}</T>
                        </TableHead>
                        <TableHead>
                          <T>{"Basis"}</T>
                        </TableHead>
                        <TableHead>
                          <T>{"Gross"}</T>
                        </TableHead>
                        <TableHead>
                          <T>{"Tax"}</T>
                        </TableHead>
                        <TableHead>
                          <T>{"Net"}</T>
                        </TableHead>
                        <TableHead>
                          <T>{"Status"}</T>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {commissions.map((c) => (
                        <TableRow key={c._id}>
                          <TableCell className="font-mono text-xs">{c.invoiceId}</TableCell>
                          <TableCell className="capitalize">
                            {String(c.kind).replace(/_/g, " ")}
                          </TableCell>
                          <TableCell>
                            {formatMoney((c.grossMinor || 0) / 100, c.currency)}
                          </TableCell>
                          <TableCell>{formatMoney((c.taxMinor || 0) / 100, c.currency)}</TableCell>
                          <TableCell className="font-medium">
                            {formatMoney((c.netMinor || 0) / 100, c.currency)}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                c.status === "paid"
                                  ? "default"
                                  : c.status === "reversed" || c.status === "disputed"
                                    ? "destructive"
                                    : "outline"
                              }
                              className="capitalize"
                            >
                              <T>{c.status ?? ""}</T>
                            </Badge>
                            {c.status === "paid" && !c.brokerConfirmedAt ? (
                              <CommissionAnswer id={c._id} reference={c.ownerPaidReference} />
                            ) : null}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </TabsContent>

          {/* Authorizations Tab */}
          <TabsContent value="authorizations" className="mt-6 space-y-6">
            <div className="rounded-xl border border-border bg-card">
              <div className="border-b border-border p-4">
                <h3 className="font-semibold">
                  <T>{"Active Scope Authorizations"}</T>
                </h3>
                <p className="text-xs text-muted-foreground">
                  <T>{"Properties, blocks, or units you are authorized to represent."}</T>
                </p>
              </div>

              {authorizations.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  <T>{"No active property or unit authorizations."}</T>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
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
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {authorizations.map((a) => (
                      <TableRow key={a._id}>
                        <TableCell className="font-medium">
                          {a.propertyTitle || "A property"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <T>{scopeLabel(a.scopeType)}</T>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {formatDate(a.grantedAt)}
                        </TableCell>
                        <TableCell>
                          <Badge variant={a.status === "active" ? "default" : "destructive"}>
                            {a.status === "active"
                              ? "Active"
                              : a.status === "revoked"
                                ? "Revoked"
                                : a.status}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>

            <div className="rounded-xl border border-border bg-card">
              <div className="border-b border-border p-4">
                <h3 className="font-semibold">
                  <T>{"Commission Agreements"}</T>
                </h3>
                <p className="text-xs text-muted-foreground">
                  <T>{"Agreed commercial commission terms associated with your authorizations."}</T>
                </p>
              </div>

              {agreements.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  <T>{"No commission agreements found."}</T>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        <T>{"Property"}</T>
                      </TableHead>
                      <TableHead>
                        <T>{"Commission"}</T>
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
                    {agreements.map((agr) => (
                      <TableRow key={agr._id}>
                        <TableCell className="font-medium">
                          {agr.propertyTitle || "A property"}
                          <T>{agr.scopeType === "unit" ? " · one unit" : ""}</T>
                        </TableCell>
                        {/* The real terms: first-month agreements carry their own % (was always
                            shown as 100%, even for a 0% agreement). */}
                        <TableCell>{describeTerms(agr as StoredTerms)}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              agr.status === "active"
                                ? "default"
                                : agr.status === "draft"
                                  ? "outline"
                                  : "destructive"
                            }
                          >
                            <T>
                              {agr.status === "active"
                                ? "Active"
                                : agr.status === "draft"
                                  ? "Waiting for you"
                                  : "Ended"}
                            </T>
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {agr.status === "draft" && (
                            <Button size="sm" onClick={() => handleAcceptAgreement(agr._id)}>
                              <T>{"Accept Terms"}</T>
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

          {/* Profile Tab */}
          <TabsContent value="profile" className="mt-6">
            <div className="rounded-xl border border-border bg-card p-6 max-w-2xl">
              <h3 className="text-lg font-semibold">
                <T>{"Broker Profile Information"}</T>
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                <T>
                  {
                    "Your profile information is reviewed by platform administrators for verification."
                  }
                </T>
              </p>

              <form onSubmit={handleSaveProfile} className="mt-6 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="agencyName">
                      <T>{"Agency Name"}</T>
                    </Label>
                    <Input
                      id="agencyName"
                      placeholder={t("e.g. Apex Real Estate")}
                      value={agencyName}
                      onChange={(e) => setAgencyName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="licenseNumber">
                      <T>{"Estate Agent License #"}</T>
                    </Label>
                    <Input
                      id="licenseNumber"
                      placeholder={t("e.g. EARB/2026/1234")}
                      value={licenseNumber}
                      onChange={(e) => setLicenseNumber(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="phone">
                      <T>{"Phone Number"}</T>
                    </Label>
                    <Input
                      id="phone"
                      placeholder="+254..."
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="email">
                      <T>{"Business Email"}</T>
                    </Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder={t("broker@example.com")}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="border-t border-border pt-4">
                  <h4 className="font-medium text-sm">
                    <T>{"Payout Method"}</T>
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
                    <div className="space-y-2">
                      <Label htmlFor="payoutType">
                        <T>{"Payout Type"}</T>
                      </Label>
                      <select
                        id="payoutType"
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                        value={payoutType}
                        onChange={(e) => setPayoutType(e.target.value as "mpesa" | "bank" | "none")}
                      >
                        <option value="none">Select later</option>
                        <option value="mpesa">M-Pesa</option>
                        <option value="bank">Bank Account</option>
                      </select>
                    </div>

                    {payoutType !== "none" && (
                      <div className="space-y-2">
                        <Label htmlFor="accountNumber">
                          <T>
                            {payoutType === "mpesa"
                              ? "M-Pesa Phone Number"
                              : "Account Number / IBAN"}
                          </T>
                        </Label>
                        <Input
                          id="accountNumber"
                          placeholder={payoutType === "mpesa" ? "+254700000000" : "Bank Account #"}
                          value={accountNumber}
                          onChange={(e) => setAccountNumber(e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-4 flex justify-end">
                  <Button type="submit" disabled={savingProfile}>
                    <T>{savingProfile ? "Saving..." : "Save Profile Information"}</T>
                  </Button>
                </div>
              </form>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </DashboardShell>
  );
}

/** BRK-3: the broker confirms the owner's payment arrived, or disputes it. */
function CommissionAnswer({ id, reference }: { id: string; reference?: string }) {
  const t = useT();
  const [done, setDone] = useState("");
  const send = async (body: Record<string, unknown>, ok: string) => {
    const res = await fetch(`/api/v1/commissions/${id}/settle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(t(json.error || "Could not save"));
      return;
    }
    toast.success(t(ok));
    setDone(ok);
  };
  if (done) return null;
  return (
    <div className="mt-2 space-y-1 text-xs">
      {reference ? (
        <p className="text-muted-foreground">{t("Owner's reference: {ref}", { ref: reference })}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          className="h-7 rounded-full"
          onClick={() => void send({ action: "confirm" }, "Thank you. Marked as received.")}
        >
          <T>{"It arrived"}</T>
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-7 rounded-full"
          onClick={() => {
            const reason = window.prompt(t("What is wrong with the payment?"));
            if (reason && reason.trim().length >= 5) {
              void send({ action: "dispute", reason: reason.trim() }, "Dispute sent to the owner.");
            }
          }}
        >
          <T>{"Not received"}</T>
        </Button>
      </div>
    </div>
  );
}
