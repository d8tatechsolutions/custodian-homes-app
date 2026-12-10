"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { DefectView } from "@/lib/crm/aftercare";
import { useT } from "@/lib/i18n/client";
import { crmSend, useCrm, useCrmData } from "./crm-client";
import { Choice, dayTime, Field, FormDialog, Loading, Pill, Section, useAction } from "./crm-ui";

interface Vendor {
  id: string;
  name: string;
  phone: string;
  trades: string[];
}

const STATUS_LABELS: Record<string, string> = {
  open: "Open",
  assigned: "With contractor",
  fixed: "Fixed, buyer to confirm",
  closed: "Closed",
  rejected: "Rejected",
};

/** Defects buyers report after handover: contractor, timers and closing. */
export function AftercareView() {
  const crm = useCrm();
  const t = useT();
  const [open, setOpen] = useState(true);
  const list = useCrmData<DefectView[]>(crm.api("/defects", { open }));
  const vendors = useCrmData<Vendor[]>(crm.api("/vendors"));
  const [acting, setActing] = useState<{
    defect: DefectView;
    action: "assign" | "fixed" | "rejected";
  } | null>(null);
  const [addingVendor, setAddingVendor] = useState(false);
  if (list.error) return <LoadError message={list.error} />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="crm-defects-open" className="flex items-center gap-2 text-sm">
          <Switch id="crm-defects-open" checked={open} onCheckedChange={setOpen} />
          <T>{"Open only"}</T>
        </label>
        <Button
          variant="outline"
          className="rounded-full sm:ml-auto"
          onClick={() => setAddingVendor(true)}
        >
          <Plus className="h-4 w-4" />
          <T>{"Add a service provider"}</T>
        </Button>
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <EmptyState
          title={t("No defects")}
          description={t(
            "Buyers report defects from their Purchases page after the keys are handed over.",
          )}
        />
      ) : (
        <ul className="space-y-3">
          {list.data.map((d) => (
            <li key={d.id} className="rounded-2xl border border-border bg-card p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">
                    {d.title}
                    {d.urgency === "urgent" && (
                      <span className="ml-2 text-xs text-destructive">{t("Urgent")}</span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    <Link
                      className="hover:underline"
                      href={crm.href(`/bookings/${d.reservationId}`)}
                    >
                      {d.unitName} · {d.projectName}
                    </Link>
                    {" · "}
                    <span className={d.late ? "text-destructive" : undefined}>
                      {t("Fix by {date}", { date: dayTime(d.dueAt) })}
                    </span>
                    {d.vendorName && ` · ${d.vendorName}`}
                  </p>
                  {d.details && <p className="mt-1 whitespace-pre-wrap">{d.details}</p>}
                  {d.photos.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {d.photos.map((p) => (
                        <a key={p} href={p} target="_blank" rel="noopener noreferrer">
                          <img
                            src={p}
                            alt=""
                            className="h-16 w-16 rounded-lg object-cover"
                            loading="lazy"
                          />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
                <Pill status={d.status} label={STATUS_LABELS[d.status] ?? d.status} />
              </div>
              {(d.status === "open" || d.status === "assigned") && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setActing({ defect: d, action: "assign" })}
                  >
                    <T>{d.vendorId ? "Change contractor" : "Send to a contractor"}</T>
                  </Button>
                  <Button size="sm" onClick={() => setActing({ defect: d, action: "fixed" })}>
                    <T>{"Mark fixed"}</T>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setActing({ defect: d, action: "rejected" })}
                  >
                    <T>{"Reject"}</T>
                  </Button>
                </div>
              )}
              {d.timeline.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                  {d.timeline.map((e, i) => (
                    <li key={i}>
                      {dayTime(e.at)} · {t(STATUS_LABELS[e.status] ?? e.status)}
                      {e.note ? ` · ${e.note}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {vendors.data && vendors.data.length > 0 && (
        <Section title="Service providers">
          <ul className="divide-y divide-border text-sm">
            {vendors.data.map((v) => (
              <li key={v.id} className="py-1.5">
                {v.name}{" "}
                <span className="text-muted-foreground">
                  · {[v.trades.join(", "), v.phone].filter(Boolean).join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {acting && (
        <DefectDialog
          defect={acting.defect}
          action={acting.action}
          vendors={vendors.data ?? []}
          onClose={() => setActing(null)}
          onSaved={() => {
            setActing(null);
            list.reload();
          }}
        />
      )}
      {addingVendor && (
        <VendorDialog
          onClose={() => setAddingVendor(false)}
          onSaved={() => {
            setAddingVendor(false);
            vendors.reload();
          }}
        />
      )}
    </div>
  );
}

function DefectDialog({
  defect,
  action,
  vendors,
  onClose,
  onSaved,
}: {
  defect: DefectView;
  action: "assign" | "fixed" | "rejected";
  vendors: Vendor[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const crm = useCrm();
  const { busy, run } = useAction();
  const [vendorId, setVendorId] = useState(defect.vendorId);
  const [note, setNote] = useState("");
  const titles = { assign: "Send to a contractor", fixed: "Mark fixed", rejected: "Reject defect" };
  return (
    <FormDialog
      open
      title={titles[action]}
      destructive={action === "rejected"}
      description={
        action === "fixed"
          ? "The buyer confirms the repair on their page."
          : action === "rejected"
            ? "Say why; the buyer is told."
            : undefined
      }
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(async () => {
          await crmSend(
            crm.api(`/defects/${defect.id}`),
            action === "assign"
              ? { action, vendorId, note: note || undefined }
              : { action, note: note || undefined },
          );
          onSaved();
        }, "Saved")
      }
    >
      {action === "assign" &&
        (vendors.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>{"Add a service provider first."}</T>
          </p>
        ) : (
          <Field label="Contractor">
            <Choice
              value={vendorId}
              onChange={setVendorId}
              placeholder="Choose a contractor"
              options={vendors.map((v) => [v.id, v.name] as const)}
            />
          </Field>
        ))}
      <Field label={action === "rejected" ? "Reason" : "Note (optional)"}>
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

function VendorDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const crm = useCrm();
  const { busy, run } = useAction();
  const [f, setF] = useState({ name: "", phone: "", email: "", trade: "" });
  return (
    <FormDialog
      open
      title="Add a service provider"
      description="Contractors don't get accounts; they are told by text when SMS is on."
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(async () => {
          await crmSend(crm.api("/vendors"), {
            ...f,
            email: f.email || undefined,
            trade: f.trade || undefined,
          });
          onSaved();
        }, "Service provider added")
      }
    >
      <Field label="Name">
        <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </Field>
      <Field label="Mobile number">
        <Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
      </Field>
      <Field label="Email (optional)">
        <Input
          type="email"
          value={f.email}
          onChange={(e) => setF({ ...f, email: e.target.value })}
        />
      </Field>
      <Field label="Trade (optional)" hint="For example plumbing, electrical, painting">
        <Input value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value })} />
      </Field>
    </FormDialog>
  );
}
