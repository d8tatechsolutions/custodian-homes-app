"use client";

import Link from "next/link";
import { useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  SALES_PERMISSION_LABELS,
  SALES_PERMISSIONS,
  SALES_TITLE_LABELS,
  type SalesPermission,
  TITLE_DEFAULT_PERMISSIONS,
} from "@/lib/crm/permissions";
import type { SalesTeamMember } from "@/lib/crm/team";
import { useT } from "@/lib/i18n/client";
import { crmSend, useCrm, useCrmData } from "./crm-client";
import { Choice, Field, FormDialog, Loading, Pill, useAction } from "./crm-ui";

const TITLE_OPTIONS = [
  ["caretaker", "Caretaker"],
  ["agent", "Agent (manages a property)"],
  ["sales", SALES_TITLE_LABELS.sales],
  ["front_desk", SALES_TITLE_LABELS.front_desk],
  ["finance", SALES_TITLE_LABELS.finance],
] as const;

/** The developer gives team members a sales title and switches each permission. */
export function TeamView() {
  const t = useT();
  const crm = useCrm();
  const team = useCrmData<SalesTeamMember[]>(crm.api("/team"));
  const [editing, setEditing] = useState<SalesTeamMember | null>(null);
  if (team.error) return <LoadError message={team.error} />;
  if (!team.data) return <Loading />;
  if (team.data.length === 0) {
    return (
      <EmptyState
        title={t("No team members yet")}
        description={t("Invite people on the Team page first; then give them a sales title here.")}
        action={
          <Button asChild className="rounded-full">
            <Link href="/dashboard/admin/team">
              <T>{"Go to Team"}</T>
            </Link>
          </Button>
        }
      />
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        <T>
          {
            "Sales agents, front desk and finance use the sales system. Each title starts with its usual permissions; switch any of them per person."
          }
        </T>
      </p>
      <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
        {team.data.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <span className="min-w-0">
              <span className="font-medium">{m.name}</span>
              <span className="block text-xs text-muted-foreground">
                {[m.email, m.phone].filter(Boolean).join(" · ")}
              </span>
              {m.permissions.length > 0 && (
                <span className="block text-xs text-muted-foreground">
                  {m.permissions.length === 1
                    ? t("1 permission on")
                    : t("{count} permissions on", { count: m.permissions.length })}
                </span>
              )}
            </span>
            <span className="flex items-center gap-2">
              <Pill
                status={m.title === "caretaker" || m.title === "agent" ? "muted" : "available"}
                label={TITLE_OPTIONS.find(([k]) => k === m.title)?.[1] ?? m.title}
              />
              <Button size="sm" variant="outline" onClick={() => setEditing(m)}>
                <T>{"Change"}</T>
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {editing && (
        <TitleDialog
          member={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            team.reload();
            crm.reload();
          }}
        />
      )}
    </div>
  );
}

function TitleDialog({
  member,
  onClose,
  onSaved,
}: {
  member: SalesTeamMember;
  onClose: () => void;
  onSaved: () => void;
}) {
  const crm = useCrm();
  const t = useT();
  const { busy, run } = useAction();
  const [title, setTitle] = useState<string>(member.title);
  const [permissions, setPermissions] = useState<SalesPermission[]>(member.permissions);
  const sales = title === "sales" || title === "front_desk" || title === "finance";
  return (
    <FormDialog
      open
      title={t("Title for {name}", { name: member.name })}
      description="Taking a sales title away also takes its permissions away."
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(async () => {
          await crmSend(
            crm.api(`/team/${member.id}`),
            { title, permissions: sales ? permissions : [] },
            "PUT",
          );
          onSaved();
        }, "Saved")
      }
    >
      <Field label="Title">
        <Choice
          value={title}
          onChange={(v) => {
            setTitle(v);
            if (v === "sales" || v === "front_desk" || v === "finance")
              setPermissions(TITLE_DEFAULT_PERMISSIONS[v]);
          }}
          options={TITLE_OPTIONS}
        />
      </Field>
      {sales && (
        <div className="space-y-2">
          {SALES_PERMISSIONS.map((p) => (
            <label
              key={p}
              htmlFor={`crm-perm-${p}`}
              className="flex items-start justify-between gap-3 text-sm"
            >
              <span>
                {t(SALES_PERMISSION_LABELS[p].label)}
                <span className="block text-xs text-muted-foreground">
                  {t(SALES_PERMISSION_LABELS[p].hint)}
                </span>
              </span>
              <Switch
                id={`crm-perm-${p}`}
                checked={permissions.includes(p)}
                onCheckedChange={(on) =>
                  setPermissions(on ? [...permissions, p] : permissions.filter((x) => x !== p))
                }
              />
            </label>
          ))}
        </div>
      )}
    </FormDialog>
  );
}
