"use client";

import { FileUp, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { type DataColumn, DataTable } from "@/components/common/DataTable";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { LEAD_SOURCE_LABELS, LEAD_STAGE_LABELS } from "@/lib/crm/lead-rules";
import type { LeadListItem } from "@/lib/crm/leads";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { crmSend, useCrm, useCrmData } from "./crm-client";
import { amountProps, Choice, day, Field, FormDialog, Pill, useAction } from "./crm-ui";

export const SCORE_LABELS: Record<string, string> = { hot: "Hot", warm: "Warm", cold: "Cold" };

const TYPED_SOURCES = ["walk_in", "phone", "referral", "other"] as const;

/** Leads: filters, the cross-project badge, adding a lead and importing a sheet. */
export function LeadsView() {
  const crm = useCrm();
  const t = useT();
  const [project, setProject] = useState("all");
  const [stage, setStage] = useState("open");
  const [score, setScore] = useState("all");
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(timer);
  }, [q]);
  const list = useCrmData<LeadListItem[]>(
    crm.api("/leads", {
      project: project === "all" ? undefined : project,
      stage: stage === "all" ? undefined : stage,
      score: score === "all" ? undefined : score,
      assigned: mine ? crm.me.userId : undefined,
      q: query || undefined,
    }),
  );
  const mayAdd = crm.me.kind === "broker" || crm.can("leads_add");

  const columns: DataColumn<LeadListItem>[] = [
    {
      key: "name",
      header: t("Name"),
      cell: (l) => (
        <Link className="font-medium hover:underline" href={crm.href(`/leads/${l.id}`)}>
          {l.name}
          <span className="block text-xs font-normal text-muted-foreground">{l.phone}</span>
          {l.alsoIn.map((a, i) => (
            <span key={i} className="block text-xs font-normal text-warning">
              {t("Also in {project} · {stage} · {agent}", {
                project: a.projectName,
                stage: t(LEAD_STAGE_LABELS[a.stage as keyof typeof LEAD_STAGE_LABELS] ?? a.stage),
                agent: a.agentName || "—",
              })}
            </span>
          ))}
        </Link>
      ),
      sortValue: (l) => l.name,
    },
    { key: "project", header: t("Project"), cell: (l) => l.projectName, hideOnMobile: true },
    {
      key: "stage",
      header: t("Stage"),
      cell: (l) => (
        <span className="flex flex-wrap gap-1">
          <Pill
            status={l.stage === "lost" ? "lost" : l.stage === "won" ? "won" : "neutral"}
            label={LEAD_STAGE_LABELS[l.stage]}
          />
          <Pill status={l.score} label={SCORE_LABELS[l.score]} />
        </span>
      ),
      sortValue: (l) => l.stage,
    },
    {
      key: "source",
      header: t("Source"),
      cell: (l) => t(LEAD_SOURCE_LABELS[l.source]),
      hideOnMobile: true,
    },
    {
      key: "agent",
      header: t("Agent"),
      cell: (l) => l.assignedToName || l.brokerName || "—",
      hideOnMobile: true,
    },
    {
      key: "contact",
      header: t("Last contact"),
      cell: (l) => day(l.lastContactAt),
      sortValue: (l) => l.lastContactAt ?? "",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="w-full sm:w-56"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("Search name, phone or email")}
          aria-label={t("Search leads")}
        />
        {crm.me.projects.length > 1 && (
          <Choice
            className="w-full sm:w-44"
            value={project}
            onChange={setProject}
            ariaLabel="Project"
            options={[
              ["all", "All projects"],
              ...crm.me.projects.map((p) => [p.id, p.name] as const),
            ]}
          />
        )}
        <Choice
          className="w-full sm:w-40"
          value={stage}
          onChange={setStage}
          ariaLabel="Stage"
          options={[
            ["open", "Open leads"],
            ["all", "All stages"],
            ...Object.entries(LEAD_STAGE_LABELS).map(([k, v]) => [k, v] as const),
          ]}
        />
        <Choice
          className="w-full sm:w-32"
          value={score}
          onChange={setScore}
          ariaLabel="Score"
          options={[
            ["all", "Any score"],
            ["hot", "Hot"],
            ["warm", "Warm"],
            ["cold", "Cold"],
          ]}
        />
        {crm.can("leads_all") && crm.me.kind !== "broker" && (
          <label htmlFor="crm-leads-mine" className="flex items-center gap-2 text-sm">
            <Switch id="crm-leads-mine" checked={mine} onCheckedChange={setMine} />
            <T>{"Mine only"}</T>
          </label>
        )}
        <div className="flex gap-2 sm:ml-auto">
          {mayAdd && (
            <Button className="rounded-full" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" />
              <T>{"Add lead"}</T>
            </Button>
          )}
          {crm.can("leads_add") && crm.me.kind !== "broker" && (
            <Button variant="outline" className="rounded-full" onClick={() => setImporting(true)}>
              <FileUp className="h-4 w-4" />
              <T>{"Import"}</T>
            </Button>
          )}
        </div>
      </div>
      <DataTable
        rows={list.data ?? []}
        columns={columns}
        getRowId={(l) => l.id}
        loading={list.loading && !list.data}
        error={list.error}
        emptyTitle={t("No leads here")}
        emptyDescription={t(
          "Leads from project links, the office QR code, the Marketplace and your team show here.",
        )}
      />
      {adding && (
        <AddLeadDialog
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            list.reload();
          }}
        />
      )}
      {importing && (
        <ImportDialog
          onClose={() => setImporting(false)}
          onDone={() => {
            setImporting(false);
            list.reload();
          }}
        />
      )}
    </div>
  );
}

function AddLeadDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const crm = useCrm();
  const { busy, run } = useAction();
  const [f, setF] = useState({
    developmentId: crm.me.projects[0]?.id ?? "",
    name: "",
    phone: "",
    email: "",
    source: "walk_in",
    unitType: "",
    budget: "",
    note: "",
    marketingConsent: false,
  });
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [key]: e.target.value });
  return (
    <FormDialog
      open
      title="Add lead"
      description="A phone already in the project adds a note to its open lead instead."
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(async () => {
          await crmSend(crm.api("/leads"), {
            developmentId: f.developmentId,
            name: f.name,
            phone: f.phone,
            email: f.email || undefined,
            source: f.source,
            unitType: f.unitType || undefined,
            budget: f.budget ? Number(f.budget) : undefined,
            note: f.note || undefined,
            marketingConsent: f.marketingConsent,
          });
          onSaved();
        }, "Lead saved")
      }
    >
      <Field label="Project">
        <Choice
          value={f.developmentId}
          onChange={(v) => setF({ ...f, developmentId: v })}
          options={crm.me.projects.map((p) => [p.id, p.name] as const)}
        />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Name">
          <Input value={f.name} onChange={set("name")} />
        </Field>
        <Field label="Mobile number">
          <Input type="tel" value={f.phone} onChange={set("phone")} />
        </Field>
        <Field label="Email (optional)">
          <Input type="email" value={f.email} onChange={set("email")} />
        </Field>
        <Field label="Source">
          <Choice
            value={f.source}
            onChange={(v) => setF({ ...f, source: v })}
            options={TYPED_SOURCES.map((s) => [s, LEAD_SOURCE_LABELS[s]] as const)}
          />
        </Field>
        <Field label="Unit type (optional)">
          <Input value={f.unitType} onChange={set("unitType")} />
        </Field>
        <Field label="Budget (optional)">
          <Input {...amountProps} value={f.budget} onChange={set("budget")} />
        </Field>
      </div>
      <Field label="Note (optional)">
        <Textarea rows={2} value={f.note} onChange={set("note")} />
      </Field>
      <label htmlFor="crm-lead-consent" className="flex items-center gap-2 text-sm">
        <Switch
          id="crm-lead-consent"
          checked={f.marketingConsent}
          onCheckedChange={(v) => setF({ ...f, marketingConsent: v })}
        />
        <T>{"Agrees to receive offers and news"}</T>
      </label>
    </FormDialog>
  );
}

function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const crm = useCrm();
  const t = useT();
  const [project, setProject] = useState(crm.me.projects[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch(crm.api("/leads/import", { project }), {
        method: "POST",
        body: form,
      });
      const json = (await res.json().catch(() => ({}))) as {
        data?: { added: number; duplicates: number; invalid: number };
        error?: string;
      };
      if (!res.ok || !json.data) throw new Error(json.error || "Could not import the leads");
      toast.success(
        t("{added} added, {duplicates} already known, {invalid} skipped", {
          added: json.data.added,
          duplicates: json.data.duplicates,
          invalid: json.data.invalid,
        }),
      );
      onDone();
    } catch (error) {
      toast.error(isUserFacingError(error) ? t(error.message) : t("Could not import the leads"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open
      title="Import leads"
      description="An Excel (.xlsx) or CSV file. The first row names the columns: Name, Phone, Email, Unit type, Budget, Notes."
      onClose={onClose}
      busy={busy}
      submitLabel="Choose file"
      onSubmit={() => input.current?.click()}
    >
      <Field label="Project">
        <Choice
          value={project}
          onChange={setProject}
          options={crm.me.projects.map((p) => [p.id, p.name] as const)}
        />
      </Field>
      <input
        ref={input}
        type="file"
        className="hidden"
        accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void upload(file);
        }}
      />
      <p className="text-xs text-muted-foreground">
        <T>
          {
            "Imported leads are shared out in turn among your sales agents. Known phones are not added twice."
          }
        </T>
      </p>
    </FormDialog>
  );
}
