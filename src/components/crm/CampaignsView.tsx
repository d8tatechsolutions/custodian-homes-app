"use client";

import { Copy, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { type DataColumn, DataTable } from "@/components/common/DataTable";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CampaignView } from "@/lib/crm/campaigns";
import { useT } from "@/lib/i18n/client";
import { crmSend, useCrm, useCrmData } from "./crm-client";
import { amountProps, Choice, Field, FormDialog, money, Pill, useAction } from "./crm-ui";
import { copyLink } from "./ProjectsView";

const CHANNELS = [
  ["facebook", "Facebook"],
  ["instagram", "Instagram"],
  ["tiktok", "TikTok"],
  ["google", "Google"],
  ["whatsapp", "WhatsApp"],
  ["sms", "SMS"],
  ["email", "Email"],
  ["radio", "Radio"],
  ["tv", "TV"],
  ["print", "Print"],
  ["billboard", "Billboard"],
  ["event", "Event"],
  ["other", "Other"],
] as const;

/** Campaigns with their tracked links and what they brought in. */
export function CampaignsView() {
  const crm = useCrm();
  const t = useT();
  const list = useCrmData<CampaignView[]>(crm.api("/campaigns"));
  const [editing, setEditing] = useState<CampaignView | "new" | null>(null);
  const columns: DataColumn<CampaignView>[] = [
    {
      key: "name",
      header: t("Campaign"),
      cell: (c) => (
        <span>
          <span className="font-medium">{c.name}</span>
          <span className="block text-xs text-muted-foreground">
            {c.projectName} · {t(CHANNELS.find(([k]) => k === c.channel)?.[1] ?? c.channel)}
          </span>
        </span>
      ),
      sortValue: (c) => c.name,
    },
    {
      key: "status",
      header: t("Status"),
      cell: (c) => (
        <Pill
          status={c.status === "active" ? "available" : "closed"}
          label={c.status === "active" ? "Active" : "Ended"}
        />
      ),
    },
    {
      key: "leads",
      header: t("Leads"),
      cell: (c) => c.leads,
      sortValue: (c) => c.leads,
      align: "right",
    },
    {
      key: "booked",
      header: t("Booked"),
      cell: (c) => c.booked,
      sortValue: (c) => c.booked,
      align: "right",
    },
    {
      key: "value",
      header: t("Sales value"),
      cell: (c) => money(c.salesValue),
      sortValue: (c) => c.salesValue,
      align: "right",
    },
    {
      key: "spent",
      header: t("Spent"),
      cell: (c) => money(c.spent),
      sortValue: (c) => c.spent,
      align: "right",
      hideOnMobile: true,
    },
    {
      key: "cpl",
      header: t("Cost per lead"),
      cell: (c) => (c.leads ? money(c.costPerLead) : "—"),
      align: "right",
      hideOnMobile: true,
    },
    {
      key: "cps",
      header: t("Cost per sale"),
      cell: (c) => (c.booked ? money(c.costPerSale) : "—"),
      align: "right",
      hideOnMobile: true,
    },
  ];
  return (
    <div className="space-y-4">
      <Button className="rounded-full" onClick={() => setEditing("new")}>
        <Plus className="h-4 w-4" />
        <T>{"New campaign"}</T>
      </Button>
      <DataTable
        rows={list.data ?? []}
        columns={columns}
        getRowId={(c) => c.id}
        loading={list.loading && !list.data}
        error={list.error}
        emptyTitle={t("No campaigns yet")}
        emptyDescription={t(
          "Each campaign gets its own link, so you see which adverts bring buyers.",
        )}
        rowActions={(c) => (
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void copyLink(c.link, t)}
              aria-label={t("Copy link")}
            >
              <Copy className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(c)} aria-label={t("Edit")}>
              <Pencil className="h-4 w-4" />
            </Button>
          </div>
        )}
      />
      {editing && (
        <CampaignDialog
          campaign={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            list.reload();
          }}
        />
      )}
    </div>
  );
}

function CampaignDialog({
  campaign,
  onClose,
  onSaved,
}: {
  campaign: CampaignView | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const crm = useCrm();
  const { busy, run } = useAction();
  const [f, setF] = useState({
    name: campaign?.name ?? "",
    developmentId: campaign?.developmentId ?? crm.me.projects[0]?.id ?? "",
    channel: campaign?.channel ?? "facebook",
    startsAt: campaign?.startsAt?.slice(0, 10) ?? "",
    endsAt: campaign?.endsAt?.slice(0, 10) ?? "",
    budget: campaign?.budget ? String(campaign.budget) : "",
    spent: campaign?.spent ? String(campaign.spent) : "",
    status: campaign?.status ?? "active",
  });
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [key]: e.target.value });
  return (
    <FormDialog
      open
      title={campaign ? "Edit campaign" : "New campaign"}
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(async () => {
          await crmSend(crm.api("/campaigns"), {
            id: campaign?.id,
            name: f.name,
            developmentId: f.developmentId,
            channel: f.channel,
            startsAt: f.startsAt || null,
            endsAt: f.endsAt || null,
            budget: f.budget ? Number(f.budget) : undefined,
            spent: f.spent ? Number(f.spent) : undefined,
            status: f.status,
          });
          onSaved();
        }, "Campaign saved")
      }
    >
      <Field label="Name">
        <Input value={f.name} onChange={set("name")} />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Project">
          <Choice
            value={f.developmentId}
            onChange={(v) => setF({ ...f, developmentId: v })}
            options={crm.me.projects.map((p) => [p.id, p.name] as const)}
          />
        </Field>
        <Field label="Channel">
          <Choice
            value={f.channel}
            onChange={(v) => setF({ ...f, channel: v })}
            options={CHANNELS}
          />
        </Field>
        <Field label="Starts">
          <Input type="date" value={f.startsAt} onChange={set("startsAt")} />
        </Field>
        <Field label="Ends">
          <Input type="date" value={f.endsAt} onChange={set("endsAt")} />
        </Field>
        <Field label="Budget">
          <Input {...amountProps} value={f.budget} onChange={set("budget")} />
        </Field>
        <Field label="Spent so far">
          <Input {...amountProps} value={f.spent} onChange={set("spent")} />
        </Field>
        {campaign && (
          <Field label="Status">
            <Choice
              value={f.status}
              onChange={(v) => setF({ ...f, status: v as "active" })}
              options={[
                ["active", "Active"],
                ["ended", "Ended"],
              ]}
            />
          </Field>
        )}
      </div>
    </FormDialog>
  );
}
