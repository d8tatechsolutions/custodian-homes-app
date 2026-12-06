"use client";

import { ShieldCheck, UserCog, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { type CustodianRow, useCustodianMutations, useCustodians } from "@/hooks/use-custodians";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { matchesQuery } from "@/lib/search";
import { RemoveFromTeamButton } from "./RemoveFromTeamButton";

export const CustodianManager = () => {
  const t = useT();
  const { custodians, loading, error, refetch } = useCustodians();
  const { updateCustodianPrivileges, pending } = useCustodianMutations();
  const [query, setQuery] = useState("");

  const visible = custodians.filter((c) => matchesQuery(query, c.name, c.email, c.phone));

  const togglePrivileged = async (c: CustodianRow, checked: boolean) => {
    const next = checked ? ["assign_privileges"] : [];
    try {
      await updateCustodianPrivileges(c.id, next);
      toast.success(
        checked
          ? t("{name} can now assign caretaker privileges", { name: c.name })
          : t("{name} is no longer privileged", { name: c.name }),
      );
      refetch();
    } catch (err) {
      toast.error(t("Could not update custodian"), {
        description: isUserFacingError(err) ? err.message : undefined,
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="mb-2 grid gap-4 sm:max-w-xs">
        <StatCard
          label="Custodians"
          value={loading ? "…" : custodians.length}
          icon={Users}
          hint="Managing your portfolio"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-lg">
            <T>{"Custodians"}</T>
          </h3>
          <p className="text-sm text-muted-foreground">
            <T>{"Custodians manage your portfolio on your behalf, scoped to your account."}</T>
          </p>
        </div>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t("Search custodians…")}
          className="w-full sm:w-56"
        />
      </div>

      {loading ? (
        <p className="text-muted-foreground">
          <T>{"Loading custodians…"}</T>
        </p>
      ) : error ? (
        <p className="text-destructive">{error}</p>
      ) : custodians.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
          <UserCog className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
          <h3 className="font-display text-xl">
            <T>{"No custodians yet"}</T>
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            <T>{"Invite a custodian to help manage your portfolio."}</T>
          </p>
        </div>
      ) : visible.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          <T>{"No custodians match your search."}</T>
        </p>
      ) : (
        <ul className="space-y-3">
          {visible.map((c) => (
            <li
              key={c.id}
              className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft md:flex-row md:items-center md:justify-between"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  <span className="break-words">{c.name}</span>
                  {c.privileges.includes("assign_privileges") && (
                    <Badge variant="secondary" className="gap-1 text-[10px]">
                      <ShieldCheck className="h-3 w-3" />
                      <T>{"Privileged"}</T>
                    </Badge>
                  )}
                </p>
                <p className="break-all text-sm text-muted-foreground">{c.email ?? "—"}</p>
                {c.phone && <p className="text-sm text-muted-foreground">{c.phone}</p>}
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm">
                  <span>
                    <span className="font-medium">
                      <T>{"Assign privileges"}</T>
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      <T>{"Can set caretaker privileges"}</T>
                    </span>
                  </span>
                  <Switch
                    aria-label={`Assign privileges for ${c.name}`}
                    checked={c.privileges.includes("assign_privileges")}
                    disabled={pending}
                    onCheckedChange={(checked) => togglePrivileged(c, checked)}
                  />
                </div>
                <RemoveFromTeamButton userId={c.id} name={c.name} onRemoved={refetch} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
