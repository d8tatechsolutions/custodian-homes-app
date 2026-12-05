"use client";

import { CheckCircle2, Clock, FileText, Plus, XCircle } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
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
import { useApplicationMutations, useApplications } from "@/hooks/use-applications";
import type { ApplicationStatus } from "@/lib/applications";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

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

const STATUS_WORD: Record<ApplicationStatus, string> = {
  approved: "Approved",
  pending: "Pending",
  rejected: "Declined",
};

/** A member's own applications: where they applied, the answer, and withdrawing a pending one. */
export function MemberApplicationsPanel({ limit }: { limit?: number }) {
  const t = useT();
  const { applications, loading, refresh } = useApplications();
  const { withdraw, pending } = useApplicationMutations();
  const rows = limit ? applications.slice(0, limit) : applications;

  const handleWithdraw = async (id: string, title: string) => {
    try {
      await withdraw(id);
      refresh();
      toast.success(t("Application withdrawn"), {
        description: t("{title} removed from your applications.", { title }),
      });
    } catch (err) {
      toast.error(t("Could not withdraw application"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    }
  };

  if (!loading && applications.length === 0) {
    return (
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
            <Plus className="h-4 w-4" />
            <T>{"Find a Home"}</T>
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>
              <T>{"Home"}</T>
            </TableHead>
            <TableHead>
              <T>{"Submitted"}</T>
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
          {loading ? (
            <TableRow>
              <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                <T>{"Loading your applications…"}</T>
              </TableCell>
            </TableRow>
          ) : (
            rows.map((app) => (
              <TableRow key={app.id}>
                <TableCell className="font-medium">
                  <Link href={`/properties/${app.propertyId}`} className="hover:underline">
                    {app.propertyTitle}
                  </Link>
                  {app.unitName ? (
                    <span className="block text-xs text-muted-foreground">
                      {t("Unit {name}", { name: app.unitName })}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {app.submittedAt ? formatDate(app.submittedAt) : "—"}
                </TableCell>
                <TableCell>
                  <Badge className={`${statusClass[app.status]} gap-1 hover:opacity-100`}>
                    {statusIcon[app.status]}
                    <T>{STATUS_WORD[app.status]}</T>
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  {app.status === "pending" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-full text-muted-foreground"
                      disabled={pending}
                      onClick={() => handleWithdraw(app.id, app.propertyTitle ?? "")}
                    >
                      <T>{"Withdraw"}</T>
                    </Button>
                  ) : app.decidedAt ? (
                    <span className="text-xs text-muted-foreground">
                      {t("Decided {date}", { date: formatDate(app.decidedAt) })}
                    </span>
                  ) : null}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
