"use client";

import { ShieldCheck, ShieldOff, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import { RemoveFromTeamButton } from "@/components/team/RemoveFromTeamButton";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  type CaretakerRow,
  useCaretakers,
  useUpdateCaretakerPrivileges,
  useUpdateCaretakerTitle,
} from "@/hooks/use-caretakers";
import { useT } from "@/lib/i18n/client";
import type { CaretakerPrivilege } from "@/lib/permissions";
import { isUserFacingError } from "@/lib/public-error";
import { matchesQuery } from "@/lib/search";

/**
 * Every caretaker privilege the server enforces, grouped for the owner. All of
 * them can be switched on here (decision 2026-11-30); none is on by default.
 */
const PRIVILEGE_GROUPS: {
  title: string;
  items: { key: CaretakerPrivilege; label: string }[];
}[] = [
  {
    title: "Property",
    items: [
      { key: "create_property", label: "Create property" },
      { key: "edit_property", label: "Edit property" },
      { key: "delete_assigned_property", label: "Delete assigned property" },
      { key: "manage_units", label: "Manage units" },
    ],
  },
  {
    title: "Tenants",
    items: [
      { key: "manage_tenants", label: "Manage tenants" },
      { key: "process_move_requests", label: "Process move requests" },
      { key: "manage_invoices", label: "Manage invoices" },
      { key: "manage_complaints", label: "Manage complaints" },
    ],
  },
  {
    title: "Work and messages",
    items: [
      { key: "manage_tasks", label: "Manage tasks" },
      { key: "manage_announcements", label: "Manage announcements" },
      { key: "send_messages", label: "Send messages" },
      { key: "manage_documents", label: "Manage documents" },
    ],
  },
];

const PRIVILEGES = PRIVILEGE_GROUPS.flatMap((g) => g.items);

interface CaretakerPrivilegesTableProps {
  /** Owner/system-admin and privileged custodians may change privileges. */
  canAssign?: boolean;
  /** Owner/system-admin may mark a caretaker as their managing agent ("Agent"). */
  canSetAgent?: boolean;
  /** Owners and privileged custodians may remove a caretaker or agent from the team. */
  canRemove?: boolean;
}

export const CaretakerPrivilegesTable = ({
  canAssign = true,
  canSetAgent = false,
  canRemove = false,
}: CaretakerPrivilegesTableProps) => {
  const t = useT();
  const { caretakers, loading, error, refetch } = useCaretakers();
  const { updatePrivileges, pendingId } = useUpdateCaretakerPrivileges();
  const { setAgent, pendingId: titlePendingId } = useUpdateCaretakerTitle();
  const [rows, setRows] = useState<CaretakerRow[]>(caretakers);
  const [query, setQuery] = useState("");

  useEffect(() => {
    setRows(caretakers);
  }, [caretakers]);

  const toggle = async (row: CaretakerRow, key: string, checked: boolean) => {
    if (!canAssign) return;
    const nextPrivileges = checked
      ? [...new Set([...row.privileges, key])]
      : row.privileges.filter((p) => p !== key);
    setRows((rs) => rs.map((r) => (r.id === row.id ? { ...r, privileges: nextPrivileges } : r)));
    try {
      const updated = await updatePrivileges(row.id, nextPrivileges);
      setRows((rs) =>
        rs.map((r) => (r.id === updated.id ? { ...r, privileges: updated.privileges } : r)),
      );
      toast.success(t("{name}'s privileges updated", { name: row.name }));
    } catch (err) {
      setRows((rs) => rs.map((r) => (r.id === row.id ? row : r)));
      const message = isUserFacingError(err) ? err.message : t("Failed to update privileges");
      toast.error(t("Could not update privileges"), { description: message });
    }
  };

  const toggleAgent = async (row: CaretakerRow, agent: boolean) => {
    if (!canSetAgent) return;
    setRows((rs) =>
      rs.map((r) => (r.id === row.id ? { ...r, staffTitle: agent ? "agent" : "" } : r)),
    );
    try {
      const staffTitle = await setAgent(row.id, agent);
      setRows((rs) => rs.map((r) => (r.id === row.id ? { ...r, staffTitle } : r)));
      toast.success(
        agent
          ? t("{name} is now shown as your agent", { name: row.name })
          : t("{name} is shown as a caretaker", { name: row.name }),
      );
    } catch (err) {
      setRows((rs) => rs.map((r) => (r.id === row.id ? row : r)));
      const message = isUserFacingError(err) ? err.message : t("Failed to update title");
      toast.error(t("Could not update title"), { description: message });
    }
  };

  if (loading) {
    return (
      <p className="text-muted-foreground">
        <T>{"Loading caretakers…"}</T>
      </p>
    );
  }

  if (error) {
    return <p className="text-destructive">{error}</p>;
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
        <h3 className="font-display text-xl">
          <T>{"No caretakers yet"}</T>
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          <T>{"Caretakers you manage will appear here once they are linked to you."}</T>
        </p>
      </div>
    );
  }

  const visible = rows.filter((c) => matchesQuery(query, c.name, c.email, c.phone));
  const known = (c: CaretakerRow) =>
    c.privileges.filter((p) => PRIVILEGES.some((x) => x.key === p));
  const fullAccess = rows.filter((c) => known(c).length === PRIVILEGES.length).length;
  const noAccess = rows.filter((c) => known(c).length === 0).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-3 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard label="Caretakers" value={rows.length} icon={Users} />
        <StatCard label="Full access" value={fullAccess} icon={ShieldCheck} hint="All privileges" />
        <StatCard label="No access" value={noAccess} icon={ShieldOff} hint="Needs setup" />
      </div>
      {!canAssign && (
        <p className="text-sm text-muted-foreground">
          <T>{"Your owner has not granted you permission to change caretaker privileges."}</T>
        </p>
      )}
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder={t("Search caretakers…")}
        className="w-full sm:w-64"
      />
      {visible.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          <T>{"No caretakers match your search."}</T>
        </p>
      ) : (
        <ul className="space-y-4">
          {visible.map((c) => (
            <li key={c.id} className="rounded-2xl border border-border bg-card p-5 shadow-soft">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    <span className="break-words">{c.name}</span>
                    {c.staffTitle === "agent" && (
                      <Badge variant="outline">
                        <T>{"Agent"}</T>
                      </Badge>
                    )}
                  </p>
                  <p className="break-all text-sm text-muted-foreground">
                    {c.email ?? c.phone ?? "—"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <Badge variant="secondary">{c.propertyCount}</Badge>{" "}
                    <T>{c.propertyCount === 1 ? "property" : "properties"}</T>
                  </p>
                </div>
                {canRemove && (
                  <div className="shrink-0">
                    <RemoveFromTeamButton userId={c.id} name={c.name} onRemoved={refetch} />
                  </div>
                )}
              </div>

              {canSetAgent && (
                <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5 text-sm">
                  <span>
                    <span className="font-medium">
                      <T>{"Managing agent"}</T>
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      <T>{"Shown as Agent instead of Caretaker"}</T>
                    </span>
                  </span>
                  <Switch
                    aria-label={`Show ${c.name} as managing agent`}
                    checked={c.staffTitle === "agent"}
                    disabled={titlePendingId === c.id}
                    onCheckedChange={(checked) => toggleAgent(c, checked)}
                  />
                </div>
              )}

              <div className="mt-4 grid gap-4 md:grid-cols-3">
                {PRIVILEGE_GROUPS.map((group) => (
                  <fieldset key={group.title} className="min-w-0 space-y-1.5">
                    <legend className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      <T>{group.title}</T>
                    </legend>
                    {group.items.map((priv) => (
                      <div
                        key={priv.key}
                        className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm"
                      >
                        <span className="min-w-0">
                          <T>{priv.label ?? ""}</T>
                        </span>
                        <Switch
                          aria-label={`${priv.label} for ${c.name}`}
                          checked={c.privileges.includes(priv.key)}
                          disabled={!canAssign || pendingId === c.id}
                          onCheckedChange={(checked) => toggle(c, priv.key, checked)}
                        />
                      </div>
                    ))}
                  </fieldset>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="text-right">
        <button
          type="button"
          className="text-xs text-muted-foreground hover:text-foreground hover:underline"
          onClick={refetch}
        >
          <T>{"Refresh"}</T>
        </button>
      </div>
    </div>
  );
};
