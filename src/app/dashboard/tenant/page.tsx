"use client";

import { CheckCircle2, Clock, FileText, XCircle } from "lucide-react";
import Link from "next/link";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { PropertyCard } from "@/components/PropertyCard";
import { RecentlyViewedProperties } from "@/components/property/RecentlyViewedProperties";
import { StatCard } from "@/components/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { tenantNav } from "@/config/dashboardNav";
import { useTenantApplications } from "@/hooks/use-applications";
import { useAuth } from "@/hooks/use-auth";
import { useProperties } from "@/hooks/use-properties";
import type { ApplicationStatus } from "@/lib/applications";
import { useT } from "@/lib/i18n/client";

const statusIcon: Record<ApplicationStatus, React.ReactNode> = {
  approved: <CheckCircle2 className="h-3.5 w-3.5" />,
  pending: <Clock className="h-3.5 w-3.5" />,
  rejected: <XCircle className="h-3.5 w-3.5" />,
};

const statusClass: Record<ApplicationStatus, string> = {
  approved: "bg-success/15 text-success",
  pending: "bg-warning/15 text-warning",
  rejected: "bg-destructive/15 text-destructive",
};

const formatDate = (iso: string) => {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
};

const TenantDashboard = () => {
  const { user } = useAuth();
  const t = useT();
  const { applications } = useTenantApplications(user?.email);
  const { properties, loading } = useProperties({ publicOnly: true });
  const recommended = properties.filter((p) => p.status === "available").slice(0, 3);

  const pendingCount = applications.filter((a) => a.status === "pending").length;
  const approvedCount = applications.filter((a) => a.status === "approved").length;
  const totalCount = applications.length;
  const approvedTitle = applications.find((a) => a.status === "approved")?.propertyTitle;
  const recent = applications.slice(0, 5);

  // Average time from submission to decision across decided applications.
  const decided = applications.filter((a) => a.decidedAt);
  const avgResponseHours =
    decided.length > 0
      ? Math.round(
          decided.reduce(
            (sum, a) =>
              sum + (new Date(a.decidedAt as string).getTime() - new Date(a.submittedAt).getTime()),
            0,
          ) /
            decided.length /
            3_600_000,
        )
      : null;
  const responseHint =
    avgResponseHours === null
      ? "Awaiting your first decision"
      : t("Avg. response {hours}h", { hours: avgResponseHours });

  return (
    <DashboardShell
      roleName="Tenant"
      nav={tenantNav}
      title={`Welcome back${user?.name ? `, ${user.name}` : ""}`}
      subtitle="Track your applications and discover new homes."
    >
      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-3 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard
          label="Total applications"
          value={totalCount}
          icon={FileText}
          href="/dashboard/tenant/requests"
        />
        <StatCard
          label="Pending review"
          value={pendingCount}
          icon={Clock}
          hint={responseHint}
          href="/dashboard/tenant/requests"
        />
        <StatCard
          label="Approved"
          value={approvedCount}
          hint={approvedTitle}
          icon={CheckCircle2}
          href="/dashboard/tenant/requests"
        />
      </div>

      <div className="mt-10">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-2xl font-semibold tracking-tight">
            <T>{"Your requests"}</T>
          </h2>
        </div>
        {recent.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
            <FileText className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 font-display text-xl">
              <T>{"No applications yet"}</T>
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              <T>{"Find a home you love and apply — we'll track the response here."}</T>
            </p>
            <Button asChild className="mt-5 rounded-full">
              <Link href="/properties">
                <T>{"Browse properties"}</T>
              </Link>
            </Button>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <T>{"Property"}</T>
                  </TableHead>
                  <TableHead>
                    <T>{"Submitted"}</T>
                  </TableHead>
                  <TableHead className="text-right">
                    <T>{"Status"}</T>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">
                      <Link href={`/properties/${r.propertyId}`} className="hover:underline">
                        {r.propertyTitle}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(r.submittedAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Badge
                        className={`${statusClass[r.status]} gap-1 capitalize hover:opacity-100`}
                      >
                        {statusIcon[r.status]}
                        <T>{r.status ?? ""}</T>
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <div className="mt-12">
        <h2 className="mb-4 font-display text-2xl font-semibold tracking-tight">
          <T>{"Recommended for you"}</T>
        </h2>
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {loading ? (
            <p className="text-muted-foreground">
              <T>{"Loading properties..."}</T>
            </p>
          ) : (
            recommended.map((p) => (
              <PropertyCard
                key={p._id}
                property={{
                  id: p._id,
                  title: p.title,
                  type: p.type,
                  location: p.location,
                  price: p.price,
                  currency: p.currency,
                  description: p.description,
                  images: p.images?.length ? p.images : ["/images/property-1.jpg"],
                  amenities: p.amenities,
                  status: p.status,
                  published: p.published,
                  ownerId: p.ownerId,
                  caretakerIds: p.caretakerIds ?? [],
                  beds: p.beds,
                  baths: p.baths,
                  area: p.area,
                }}
              />
            ))
          )}
        </div>
        <RecentlyViewedProperties />
      </div>
    </DashboardShell>
  );
};

export default TenantDashboard;
