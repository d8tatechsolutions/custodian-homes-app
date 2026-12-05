"use client";

import { Inbox, Loader2, Mail, Phone } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { ENQUIRY_STATUS_LABEL, saleFetch } from "./sale-ui";

interface EnquiryRow {
  _id: string;
  saleListingId: string;
  title: string;
  viaBroker: boolean;
  name: string;
  phone: string;
  email: string;
  message: string;
  status: string;
  createdAt: string | null;
}

/**
 * Buyer enquiries on homes for sale. Owners see all of theirs; brokers see the
 * buyers they brought through their share link.
 */
export function SaleEnquiriesPanel({ side }: { side: "owner" | "broker" }) {
  const t = useT();
  const [rows, setRows] = useState<EnquiryRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const j = await saleFetch<{ data: EnquiryRow[] }>("/api/v1/sale-enquiries");
      setRows(j.data ?? []);
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not load enquiries"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const setStatus = async (row: EnquiryRow, status: string) => {
    try {
      await saleFetch(`/api/v1/sale-enquiries/${row._id}`, { method: "PATCH", body: { status } });
      setRows((rs) => rs.map((r) => (r._id === row._id ? { ...r, status } : r)));
    } catch (error) {
      toast.error(t(isUserFacingError(error) ? error.message : "Could not update the enquiry"));
    }
  };

  if (loading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> <T>{"Loading…"}</T>
      </p>
    );
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Inbox}
        title={t("No buyer enquiries yet")}
        description={t(
          side === "owner"
            ? "When someone asks about buying one of your homes, their details show here."
            : "Buyers who ask about a home through your share link show here.",
        )}
      />
    );
  }
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <article key={r._id} className="rounded-2xl border border-border bg-card p-4 shadow-soft">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="break-words font-medium">{r.name}</p>
              <p className="break-words text-sm text-muted-foreground">{r.title}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {side === "owner" && r.viaBroker ? (
                <Badge variant="outline">
                  <T>{"Through your broker"}</T>
                </Badge>
              ) : null}
              <Select value={r.status} onValueChange={(v) => setStatus(r, v)}>
                <SelectTrigger className="h-8 w-[9.5rem]" aria-label={t("Enquiry status")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(ENQUIRY_STATUS_LABEL).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {t(label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1.5 text-primary">
              <Phone className="h-3.5 w-3.5" /> {r.phone}
            </a>
            {r.email ? (
              <a
                href={`mailto:${r.email}`}
                className="inline-flex min-w-0 items-center gap-1.5 break-all text-primary"
              >
                <Mail className="h-3.5 w-3.5 shrink-0" /> {r.email}
              </a>
            ) : null}
          </div>
          {r.message ? (
            <p className="mt-2 whitespace-pre-wrap break-words text-sm">{r.message}</p>
          ) : null}
          {r.createdAt ? (
            <p className="mt-2 text-xs text-muted-foreground">{formatDate(r.createdAt)}</p>
          ) : null}
        </article>
      ))}
    </div>
  );
}
