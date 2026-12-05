"use client";

import { Check, FileText, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { ACCOUNT_TYPE_LABELS } from "@/lib/role-labels";
import { DOCUMENT_LABELS, type VerificationDocumentKind } from "@/lib/verification";

interface Row {
  id: string;
  name: string;
  email: string;
  phone: string;
  /** From Identity & verification; to match against the ID document. */
  idNumber: string;
  joinedAt: string | null;
  status: string;
  accountType: string;
  legalName: string;
  registrationNumber: string;
  earbNumber: string;
  documents: { kind: VerificationDocumentKind; url: string; name: string }[];
  submittedAt: string | null;
  reviewedAt: string | null;
  note: string;
  missing: string[][];
}

type View = "pending" | "verified" | "rejected";

/** Owners, property managers and developers waiting to be verified (decision 2026-12-03). */
export function VerificationQueue() {
  const t = useT();
  const [view, setView] = useState<View>("pending");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [rejecting, setRejecting] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/admin/verifications?status=${view}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      setRows(res.ok && Array.isArray(json.data) ? json.data : []);
    } finally {
      setLoading(false);
    }
  }, [view]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (row: Row, action: "approve" | "reject") => {
    setBusy(row.id);
    try {
      const res = await fetch(`/api/v1/admin/verifications/${row.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(action === "reject" ? { note: note.trim() } : {}) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not save the decision");
      toast.success(t(action === "approve" ? "Account verified" : "Sent back to the account"));
      setRejecting("");
      setNote("");
      await load();
    } catch (err) {
      toast.error(t("Could not save the decision"), {
        description: isUserFacingError(err) ? t(err.message) : undefined,
      });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-6">
      <Tabs value={view} onValueChange={(v) => setView(v as View)}>
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="pending">
            <T>{"Waiting"}</T>
          </TabsTrigger>
          <TabsTrigger value="verified">
            <T>{"Verified"}</T>
          </TabsTrigger>
          <TabsTrigger value="rejected">
            <T>{"Not approved"}</T>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {loading ? (
        <p className="text-sm text-muted-foreground">
          <T>{"Loading…"}</T>
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          <T>{view === "pending" ? "Nobody is waiting to be verified." : "Nothing here yet."}</T>
        </p>
      ) : (
        <ul className="space-y-4">
          {rows.map((row) => (
            <li key={row.id} className="rounded-2xl border border-border bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{row.legalName || row.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {row.name} · {row.email || row.phone}
                  </p>
                </div>
                <Badge variant="outline" className="rounded-full">
                  {t(ACCOUNT_TYPE_LABELS[row.accountType] ?? "Owner")}
                </Badge>
              </div>
              <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <div>
                  <dt className="inline text-muted-foreground">{t("ID number")}: </dt>
                  <dd className="inline font-mono">{row.idNumber || t("Not given")}</dd>
                </div>
                {row.registrationNumber ? (
                  <div>
                    <dt className="inline text-muted-foreground">
                      {t("Business registration number")}:{" "}
                    </dt>
                    <dd className="inline">{row.registrationNumber}</dd>
                  </div>
                ) : null}
                {row.earbNumber ? (
                  <div>
                    <dt className="inline text-muted-foreground">
                      {t("EARB registration number")}:{" "}
                    </dt>
                    <dd className="inline">{row.earbNumber}</dd>
                  </div>
                ) : null}
                {row.submittedAt ? (
                  <div>
                    <dt className="inline text-muted-foreground">{t("Sent")}: </dt>
                    <dd className="inline">{formatDate(row.submittedAt)}</dd>
                  </div>
                ) : null}
                {row.note ? (
                  <div className="sm:col-span-2">
                    <dt className="inline text-muted-foreground">{t("Note")}: </dt>
                    <dd className="inline">{row.note}</dd>
                  </div>
                ) : null}
              </dl>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {row.documents.map((doc) => (
                  <li key={doc.url}>
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="flex items-center gap-2 rounded-xl border border-border p-3 text-sm hover:bg-muted/50"
                    >
                      <FileText className="h-4 w-4 shrink-0 text-primary" />
                      <span className="min-w-0 truncate">{t(DOCUMENT_LABELS[doc.kind])}</span>
                    </a>
                  </li>
                ))}
              </ul>
              {row.status === "pending" && (
                <div className="mt-4 space-y-2">
                  {rejecting === row.id ? (
                    <>
                      <Textarea
                        value={note}
                        maxLength={500}
                        placeholder={t("What is missing or wrong? The account sees this.")}
                        onChange={(e) => setNote(e.target.value)}
                      />
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                        <Button
                          variant="outline"
                          className="rounded-full"
                          onClick={() => setRejecting("")}
                        >
                          <T>{"Cancel"}</T>
                        </Button>
                        <Button
                          className="rounded-full"
                          disabled={busy === row.id || note.trim().length < 3}
                          onClick={() => void decide(row, "reject")}
                        >
                          <T>{"Send back"}</T>
                        </Button>
                      </div>
                    </>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
                      <Button
                        variant="outline"
                        className="rounded-full"
                        disabled={busy === row.id}
                        onClick={() => setRejecting(row.id)}
                      >
                        <X className="mr-1 h-4 w-4" />
                        <T>{"Not approved"}</T>
                      </Button>
                      <Button
                        className="rounded-full"
                        disabled={busy === row.id}
                        onClick={() => void decide(row, "approve")}
                      >
                        <Check className="mr-1 h-4 w-4" />
                        <T>{"Verify"}</T>
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
