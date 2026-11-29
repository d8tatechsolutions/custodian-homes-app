"use client";

import { ShieldCheck, ShieldOff, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import { RemoveFromTeamButton } from "@/components/team/RemoveFromTeamButton";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  type CaretakerRow,
  useCaretakers,
  useUpdateCaretakerPrivileges,
  useUpdateCaretakerTitle,
} from "@/hooks/use-caretakers";
import { matchesQuery } from "@/lib/search";

const PRIVILEGES = [
  { key: "create_property", label: "Create property" },
  { key: "edit_property", label: "Edit property" },
  { key: "delete_assigned_property", label: "Delete assigned property" },
  { key: "manage_tenants", label: "Manage tenants" },
  { key: "manage_tasks", label: "Manage tasks" },
] as const;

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
      toast.success(`${row.name}'s privileges updated`);
    } catch (err) {
      setRows((rs) => rs.map((r) => (r.id === row.id ? row : r)));
      const message = err instanceof Error ? err.message : "Failed to update privileges";
      toast.error("Could not update privileges", { description: message });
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
        agent ? `${row.name} is now shown as your agent` : `${row.name} is shown as a caretaker`,
      );
    } catch (err) {
      setRows((rs) => rs.map((r) => (r.id === row.id ? row : r)));
      const message = err instanceof Error ? err.message : "Failed to update title";
      toast.error("Could not update title", { description: message });
    }
  };

  if (loading) {
    return <p className="text-muted-foreground">Loading caretakers…</p>;
  }

  if (error) {
    return <p className="text-destructive">{error}</p>;
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
        <h3 className="font-display text-xl">No caretakers yet</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Caretakers you manage will appear here once they are linked to you.
        </p>
      </div>
    );
  }

  const visible = rows.filter((c) => matchesQuery(query, c.name, c.email, c.phone));

  const allPrivileges = PRIVILEGES.length;
  const fullAccess = rows.filter((c) => c.privileges.length === allPrivileges).length;
  const noAccess = rows.filter((c) => c.privileges.length === 0).length;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <StatCard label="Caretakers" value={rows.length} icon={Users} />
        <StatCard label="Full access" value={fullAccess} icon={ShieldCheck} hint="All privileges" />
        <StatCard label="No access" value={noAccess} icon={ShieldOff} hint="Needs setup" />
      </div>
      {!canAssign && (
        <p className="text-sm text-muted-foreground">
          Your owner has not granted you permission to change caretaker privileges.
        </p>
      )}
      <SearchInput
        value={query}
        onChange={setQuery}
        placeholder="Search caretakers…"
        className="w-full sm:w-64"
      />
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Properties</TableHead>
              {canSetAgent && <TableHead className="text-center">Managing agent</TableHead>}
              <TableHead className="text-center">
                <span className="sr-only">Create property</span>
              </TableHead>
              <TableHead className="text-center">
                <span className="sr-only">Edit property</span>
              </TableHead>
              <TableHead className="text-center">
                <span className="sr-only">Delete assigned property</span>
              </TableHead>
              <TableHead className="text-center">
                <span className="sr-only">Manage tenants</span>
              </TableHead>
              <TableHead className="text-center">
                <span className="sr-only">Manage tasks</span>
              </TableHead>
              {canRemove && (
                <TableHead className="text-right">
                  <span className="sr-only">Remove from team</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={8 + (canSetAgent ? 1 : 0) + (canRemove ? 1 : 0)}
                  className="py-8 text-center text-muted-foreground"
                >
                  No caretakers match your search.
                </TableCell>
              </TableRow>
            ) : (
              visible.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">
                    <span className="inline-flex items-center gap-2">
                      {c.name}
                      {c.staffTitle === "agent" && <Badge variant="outline">Agent</Badge>}
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {c.email ?? c.phone ?? "—"}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">{c.propertyCount}</Badge>
                  </TableCell>
                  {canSetAgent && (
                    <TableCell className="text-center">
                      <Switch
                        aria-label={`Show ${c.name} as managing agent`}
                        checked={c.staffTitle === "agent"}
                        disabled={titlePendingId === c.id}
                        onCheckedChange={(checked) => toggleAgent(c, checked)}
                      />
                    </TableCell>
                  )}
                  {PRIVILEGES.map((priv) => (
                    <TableCell key={priv.key} className="text-center">
                      <Switch
                        aria-label={`${priv.label} for ${c.name}`}
                        checked={c.privileges.includes(priv.key)}
                        disabled={!canAssign || pendingId === c.id}
                        onCheckedChange={(checked) => toggle(c, priv.key, checked)}
                      />
                    </TableCell>
                  ))}
                  {canRemove && (
                    <TableCell className="text-right">
                      <RemoveFromTeamButton userId={c.id} name={c.name} onRemoved={refetch} />
                    </TableCell>
                  )}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        <div className="border-t border-border px-4 py-2 text-right">
          <button
            type="button"
            className="text-xs text-muted-foreground hover:text-foreground hover:underline"
            onClick={refetch}
          >
            Refresh
          </button>
        </div>
      </div>
    </div>
  );
};
