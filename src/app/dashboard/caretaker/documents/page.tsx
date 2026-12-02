"use client";

import { FileStack, FileText, FileUser, SearchX } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { LoadError } from "@/components/common/LoadError";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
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
import { useAuth } from "@/hooks/use-auth";
import { useCaretakerNav } from "@/hooks/use-caretaker-nav";
import { useDocuments } from "@/hooks/use-documents";
import { useProperties } from "@/hooks/use-properties";
import { useTenants } from "@/hooks/use-tenants";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { NO_ACCESS_MESSAGE } from "@/lib/not-assigned";
import { matchesQuery } from "@/lib/search";

const CaretakerDocumentsPage = () => {
  const t = useT();
  const nav = useCaretakerNav();
  const { user } = useAuth();
  const { properties } = useProperties();
  // This page lists tenants and their files: it needs both "Manage tenants" and
  // "Manage documents". Without them nothing is requested and a calm notice shows.
  const privileges = user?.privileges ?? [];
  const canView = privileges.includes("manage_tenants") && privileges.includes("manage_documents");
  const { tenants, loading: tenantsLoading } = useTenants(undefined, { enabled: canView });
  const { items, loading: documentsLoading } = useDocuments({ enabled: canView });
  const [query, setQuery] = useState("");

  const allowedPropertyIds = useMemo(
    () =>
      new Set(
        properties.filter((p) => (p.caretakerIds ?? []).includes(user?.id ?? "")).map((p) => p._id),
      ),
    [properties, user?.id],
  );

  const scopedTenants = useMemo(
    () => tenants.filter((t) => allowedPropertyIds.has(t.propertyId)),
    [tenants, allowedPropertyIds],
  );

  const documentsByTenant = useMemo(() => {
    const map = new Map<string, number>();
    for (const doc of items) {
      if (doc.tenantId) map.set(doc.tenantId, (map.get(doc.tenantId) ?? 0) + 1);
    }
    return map;
  }, [items]);

  const visibleTenants = scopedTenants.filter((t) =>
    matchesQuery(query, t.name, t.email, t.unit?.name),
  );

  const withDocuments = scopedTenants.filter((t) => (documentsByTenant.get(t._id) ?? 0) > 0).length;
  const withoutDocuments = scopedTenants.length - withDocuments;

  const loading = tenantsLoading || documentsLoading;

  if (!canView) {
    return (
      <DashboardShell
        roleName="Caretaker"
        nav={nav}
        title={t("Tenant documents")}
        subtitle="Check that every tenant has their paperwork on file."
      >
        <LoadError message={NO_ACCESS_MESSAGE} />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell
      roleName="Caretaker"
      nav={nav}
      title={t("Tenant documents")}
      subtitle="Check that every tenant has their paperwork on file."
    >
      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <StatCard label="Tenants" value={loading ? "…" : scopedTenants.length} icon={FileUser} />
        <StatCard label="With documents" value={loading ? "…" : withDocuments} icon={FileStack} />
        <StatCard
          label="Missing documents"
          value={loading ? "…" : withoutDocuments}
          icon={SearchX}
          hint="No files on record"
        />
        <StatCard label="Total documents" value={loading ? "…" : items.length} icon={FileText} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t("Search tenants…")}
          className="w-full sm:w-64"
        />
        <Button asChild variant="outline" className="rounded-full">
          <Link href="/dashboard/caretaker/tenants">
            <T>{"Manage tenants"}</T>
          </Link>
        </Button>
      </div>

      <div className="mt-6 overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <T>{"Tenant"}</T>
              </TableHead>
              <TableHead>
                <T>{"Unit"}</T>
              </TableHead>
              <TableHead>
                <T>{"Status"}</T>
              </TableHead>
              <TableHead className="text-right">
                <T>{"Documents"}</T>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  <T>{"Loading tenants…"}</T>
                </TableCell>
              </TableRow>
            ) : visibleTenants.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  <FileUser className="mx-auto mb-2 h-6 w-6 opacity-50" />
                  <T>
                    {scopedTenants.length === 0
                      ? "No tenants are assigned to your properties yet."
                      : "No tenants match your search."}
                  </T>
                </TableCell>
              </TableRow>
            ) : (
              visibleTenants.map((tenant) => {
                const count = documentsByTenant.get(tenant._id) ?? 0;
                return (
                  <TableRow key={tenant._id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-primary/10 font-display font-semibold text-primary">
                          {tenant.name.slice(0, 1)}
                        </div>
                        <div>
                          <p className="font-medium">{tenant.name}</p>
                          <p className="text-xs text-muted-foreground">{tenant.email}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {tenant.unit?.name ?? "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="capitalize">
                        <T>{tenant.status ?? ""}</T>
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {count > 0 ? (
                        <Badge className="bg-success/15 text-success hover:opacity-100">
                          {count} <T>{"on file"}</T>
                        </Badge>
                      ) : (
                        <Badge className="bg-destructive/15 text-destructive hover:opacity-100">
                          <T>{"Missing"}</T>
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {!loading && items.length > 0 && (
        <p className="mt-4 text-xs text-muted-foreground">
          <T>{"Last document added"}</T> {formatDate(items[0].uploadedAt)} · {items.length}{" "}
          <T>{"documents across"}</T> {withDocuments} <T>{"tenants."}</T>
        </p>
      )}
    </DashboardShell>
  );
};

export default CaretakerDocumentsPage;
