"use client";

import { ChevronDown, ChevronUp, FileDown, KeyRound, Plus } from "lucide-react";
import { useState } from "react";
import { crmSend, useCrmData } from "@/components/crm/crm-client";
import {
  Choice,
  day,
  dayTime,
  Field,
  FormDialog,
  Loading,
  money,
  Pill,
  useAction,
} from "@/components/crm/crm-ui";
import { SalesUpload } from "@/components/crm/SalesUpload";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { buyerPurchaseDetail } from "@/lib/crm/buyer";
import {
  CONVEYANCING_LABELS,
  CONVEYANCING_STAGES,
  DOCUMENT_KINDS,
  DOCUMENT_LABELS,
} from "@/lib/crm/document-rules";
import { useT } from "@/lib/i18n/client";

type Detail = Awaited<ReturnType<typeof buyerPurchaseDetail>>;

const DEFECT_LABELS: Record<string, string> = {
  open: "Reported",
  assigned: "With a contractor",
  fixed: "Fixed: please confirm",
  closed: "Closed",
  rejected: "Not accepted",
};

/** The buyer links a sale the developer recorded, with the code on their offer letter. */
export function ClaimPurchase({ onClaimed }: { onClaimed: () => void }) {
  const { busy, run } = useAction();
  const [code, setCode] = useState("");
  return (
    <form
      className="space-y-2 rounded-2xl border border-border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const { linked } = await crmSend<{ linked: number }>("/api/v1/purchases/claim", { code });
          setCode("");
          if (linked > 0) onClaimed();
        }, "Purchase linked to your account");
      }}
    >
      <label htmlFor="buyer-code" className="block text-sm font-medium">
        <T>{"Bought from a developer? Enter your buyer code"}</T>
      </label>
      <div className="flex gap-2">
        <Input
          id="buyer-code"
          className="min-w-0 flex-1"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          maxLength={12}
          autoComplete="off"
        />
        <Button type="submit" className="shrink-0" disabled={busy || code.trim().length < 6}>
          <T>{"Link"}</T>
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        <T>
          {
            "It is on your offer letter. Your account's email or phone must match the developer's file."
          }
        </T>
      </p>
    </form>
  );
}

/** Papers, receipts, conveyancing, handover, defects and service charge for one purchase. */
export function PurchaseExtras({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-4 border-t border-border pt-3">
      <Button variant="ghost" size="sm" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        <T>{"Papers, receipts and handover"}</T>
      </Button>
      {open && <ExtrasBody id={id} />}
    </div>
  );
}

function ExtrasBody({ id }: { id: string }) {
  const t = useT();
  const detail = useCrmData<Detail>(`/api/v1/purchases/${id}`);
  const { busy, run } = useAction();
  const [kind, setKind] = useState<string>("id_copy");
  const [reporting, setReporting] = useState(false);
  const [rejecting, setRejecting] = useState<{ kind: "snag" | "defect"; id: string } | null>(null);
  if (detail.error) return <p className="text-sm text-destructive">{t(detail.error)}</p>;
  if (!detail.data) return <Loading />;
  const d = detail.data;
  const post = (body: unknown, done: string) =>
    run(async () => {
      await crmSend(`/api/v1/purchases/${id}`, body);
      detail.reload();
    }, done);
  const pdf = (kind: string, ref?: string) =>
    `/api/v1/purchases/${id}/pdf?kind=${kind}${ref ? `&ref=${encodeURIComponent(ref)}` : ""}`;
  const stageIndex = CONVEYANCING_STAGES.indexOf(
    d.conveyancing.stage as (typeof CONVEYANCING_STAGES)[number],
  );

  return (
    <div className="mt-3 space-y-5 text-sm">
      {d.statement && (
        <div className="space-y-2">
          <h3 className="font-medium">
            <T>{"Statement"}</T>
          </h3>
          <p>
            {t("Paid {paid} of {price}. Still owed {owed}.", {
              paid: money(d.statement.paid),
              price: money(d.statement.price),
              owed: money(d.statement.owed),
            })}
            {d.statement.overdue > 0 && (
              <span className="text-destructive">
                {" "}
                {t("Overdue: {amount}", { amount: money(d.statement.overdue) })}
              </span>
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <a href={pdf("statement")} target="_blank" rel="noopener">
                <FileDown className="h-4 w-4" />
                {t("Statement")}
              </a>
            </Button>
            <Button asChild size="sm" variant="outline">
              <a href={pdf("schedule")} target="_blank" rel="noopener">
                <FileDown className="h-4 w-4" />
                {t("Payment schedule")}
              </a>
            </Button>
            <Button asChild size="sm" variant="outline">
              <a href={pdf("offer_letter")} target="_blank" rel="noopener">
                <FileDown className="h-4 w-4" />
                {t("Offer letter")}
              </a>
            </Button>
          </div>
          {d.statement.documents.length > 0 && (
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
              {d.statement.documents.map((doc) => (
                <li key={doc.id}>
                  <a
                    className="text-primary hover:underline"
                    href={pdf("receipt", doc.id)}
                    target="_blank"
                    rel="noopener"
                  >
                    {doc.number} · {money(doc.amount)} · {day(doc.date)}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {d.demandNotes.map((n) => (
            <p key={n.number}>
              <a
                className="text-destructive hover:underline"
                href={pdf("demand_note", n.number)}
                target="_blank"
                rel="noopener"
              >
                {t("Demand note {number}: {amount} overdue, pay by {date}", {
                  number: n.number,
                  amount: money(n.overdue),
                  date: day(n.payBy),
                })}
              </a>
            </p>
          ))}
        </div>
      )}

      {d.documents.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-medium">
            <T>{"Your papers"}</T>
          </h3>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {d.documents.map((doc, i) => (
              <li
                key={`${doc.kind}-${i}`}
                className="flex flex-wrap items-center justify-between gap-2 p-2"
              >
                <span>
                  {t(DOCUMENT_LABELS[doc.kind as keyof typeof DOCUMENT_LABELS] ?? doc.kind)}
                </span>
                <Pill
                  status={doc.status}
                  label={
                    doc.status === "checked"
                      ? "Checked"
                      : doc.status === "uploaded"
                        ? "Sent"
                        : "Needed"
                  }
                />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <Choice
              className="w-full sm:w-64"
              value={kind}
              onChange={setKind}
              ariaLabel="Document"
              options={DOCUMENT_KINDS.map((k) => [k, DOCUMENT_LABELS[k]] as const)}
            />
            <SalesUpload
              label="Send a document"
              onUploaded={(files) =>
                void post(
                  { action: "document", kind, fileUrl: files[0].url, fileName: files[0].name },
                  "Sent to the developer",
                )
              }
            />
          </div>
        </div>
      )}

      {(d.conveyancing.stage || d.agreementDueAt || d.agreementSignedAt) && (
        <div className="space-y-2">
          <h3 className="font-medium">
            <T>{"Sale agreement and title"}</T>
          </h3>
          <p>
            {d.agreementSignedAt
              ? t("Agreement signed {date}", { date: day(d.agreementSignedAt) })
              : d.agreementDueAt
                ? t("Agreement to be signed by {date}", { date: day(d.agreementDueAt) })
                : ""}
          </p>
          {d.conveyancing.stage && (
            <ol className="flex flex-wrap gap-1">
              {CONVEYANCING_STAGES.map((s, i) => (
                <li
                  key={s}
                  className={`rounded-full border px-2 py-0.5 text-xs ${i <= stageIndex ? "border-primary bg-primary/10" : "border-border text-muted-foreground"}`}
                >
                  {t(CONVEYANCING_LABELS[s])}
                </li>
              ))}
            </ol>
          )}
          {d.finance && (
            <p className="text-muted-foreground">
              {t("Finance: {lender}", { lender: d.finance.lender })}
            </p>
          )}
        </div>
      )}

      {(d.snags.length > 0 || d.keysHandedAt) && (
        <div className="space-y-2">
          <h3 className="font-medium">
            <T>{"Handover"}</T>
          </h3>
          {d.keysHandedAt && (
            <p className="flex items-center gap-2">
              <KeyRound className="h-4 w-4" />
              {t("Keys handed over {date}", { date: day(d.keysHandedAt) })}
            </p>
          )}
          <ul className="divide-y divide-border rounded-xl border border-border">
            {d.snags.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-2">
                <span>
                  {s.title}
                  {s.room && <span className="text-muted-foreground"> · {s.room}</span>}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <Pill
                    status={
                      s.status === "signed_off" ? "done" : s.status === "fixed" ? "fixed" : "open"
                    }
                    label={
                      s.status === "signed_off"
                        ? "Signed off"
                        : s.status === "fixed"
                          ? "Fixed: please check"
                          : "Being fixed"
                    }
                  />
                  {s.status === "fixed" && (
                    <>
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          void post({ action: "snag", snagId: s.id, accept: true }, "Signed off")
                        }
                      >
                        <T>{"Accept"}</T>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setRejecting({ kind: "snag", id: s.id })}
                      >
                        <T>{"Not fixed"}</T>
                      </Button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {d.keysHandedAt && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">
              <T>{"Defects"}</T>
            </h3>
            <Button size="sm" variant="outline" onClick={() => setReporting(true)}>
              <Plus className="h-4 w-4" />
              <T>{"Report a defect"}</T>
            </Button>
          </div>
          {d.defects.length === 0 ? (
            <p className="text-muted-foreground">
              <T>{"Nothing reported."}</T>
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {d.defects.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 p-2">
                  <span>
                    {x.title}
                    <span className="block text-xs text-muted-foreground">
                      {t("Fix by {date}", { date: dayTime(x.dueAt) })}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <Pill status={x.status} label={DEFECT_LABELS[x.status] ?? x.status} />
                    {x.status === "fixed" && (
                      <>
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void post(
                              { action: "defect_confirm", defectId: x.id, fixed: true },
                              "Thank you",
                            )
                          }
                        >
                          <T>{"It's fixed"}</T>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setRejecting({ kind: "defect", id: x.id })}
                        >
                          <T>{"Not fixed"}</T>
                        </Button>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {d.serviceCharge && (
        <div className="space-y-1">
          <h3 className="font-medium">
            <T>{"Service charge"}</T>
          </h3>
          {d.serviceCharge.monthlyAmount > 0 && (
            <p>{t("{amount} a month", { amount: money(d.serviceCharge.monthlyAmount) })}</p>
          )}
          {d.serviceCharge.covers && (
            <p className="whitespace-pre-wrap text-muted-foreground">{d.serviceCharge.covers}</p>
          )}
          <p className="text-muted-foreground">
            {[d.serviceCharge.managedBy, d.serviceCharge.contactPhone, d.serviceCharge.contactEmail]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {d.serviceCharge.documents.map((doc) => (
            <a
              key={doc.fileKey}
              className="block text-primary hover:underline"
              href={doc.fileKey}
              target="_blank"
              rel="noopener noreferrer"
            >
              {doc.name}
            </a>
          ))}
        </div>
      )}

      {reporting && (
        <DefectDialog
          id={id}
          onClose={() => setReporting(false)}
          onSaved={() => {
            setReporting(false);
            detail.reload();
          }}
        />
      )}
      {rejecting && (
        <NotFixedDialog
          onClose={() => setRejecting(null)}
          onSave={(note) => {
            const body =
              rejecting.kind === "snag"
                ? { action: "snag", snagId: rejecting.id, accept: false, note }
                : { action: "defect_confirm", defectId: rejecting.id, fixed: false, note };
            setRejecting(null);
            void post(body, "Sent back to the developer");
          }}
        />
      )}
    </div>
  );
}

function NotFixedDialog({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (note: string) => void;
}) {
  const [note, setNote] = useState("");
  return (
    <FormDialog
      open
      title="What is still wrong?"
      onClose={onClose}
      onSubmit={() => onSave(note)}
      submitLabel="Send"
    >
      <Field label="Details">
        <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

function DefectDialog({
  id,
  onClose,
  onSaved,
}: {
  id: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const { busy, run } = useAction();
  const [f, setF] = useState({ title: "", details: "", urgency: "normal" });
  const [photos, setPhotos] = useState<string[]>([]);
  return (
    <FormDialog
      open
      title="Report a defect"
      description="Within the defects period after handover. Urgent: water, power or safety."
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(async () => {
          await crmSend(`/api/v1/purchases/${id}`, {
            action: "defect",
            title: f.title,
            details: f.details || undefined,
            urgency: f.urgency,
            photos,
          });
          onSaved();
        }, "Defect reported")
      }
    >
      <Field label="What is wrong">
        <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </Field>
      <Field label="Details">
        <Textarea
          rows={3}
          value={f.details}
          onChange={(e) => setF({ ...f, details: e.target.value })}
        />
      </Field>
      <Field label="How urgent">
        <Choice
          value={f.urgency}
          onChange={(v) => setF({ ...f, urgency: v })}
          options={[
            ["normal", "Normal"],
            ["urgent", "Urgent (water, power, safety)"],
          ]}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <SalesUpload
          label="Add photos"
          accept="image/*"
          multiple
          onUploaded={(files) => setPhotos([...photos, ...files.map((x) => x.url)].slice(0, 8))}
        />
        {photos.length > 0 && (
          <span className="text-xs text-muted-foreground">
            {photos.length === 1 ? t("1 photo") : t("{count} photos", { count: photos.length })}
          </span>
        )}
      </div>
    </FormDialog>
  );
}
