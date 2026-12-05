"use client";

import { KeyRound } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useProperties } from "@/hooks/use-properties";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { roleLabel } from "@/lib/role-labels";

interface AccessRow {
  id: string;
  principalUserId: string;
  principalName: string;
  principalStaffTitle: string;
  accessRole: string;
  scopeType: "property" | "block" | "unit";
  permissions: string[];
  status: "pending" | "active" | "suspended" | "revoked" | "expired";
  reason: string;
  grantedByName: string;
  grantedAt: string | null;
  revokedByName: string;
  revokedAt: string | null;
}

const STATUS_LABEL: Record<AccessRow["status"], string> = {
  pending: "Waiting to accept",
  active: "Active",
  suspended: "Paused",
  revoked: "Ended",
  expired: "Expired",
};

const SCOPE_LABEL: Record<AccessRow["scopeType"], string> = {
  property: "Whole property",
  block: "One block",
  unit: "One unit",
};

function AccessCard({ row }: { row: AccessRow }) {
  const ended = row.status === "revoked" || row.status === "expired";
  return (
    <li className="rounded-2xl border border-border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-medium">
            {row.principalName || <T>{"Removed account"}</T>}
          </p>
          <p className="text-sm text-muted-foreground">
            <T>{roleLabel(row.accessRole, row.principalStaffTitle) ?? ""}</T> ·{" "}
            <T>{SCOPE_LABEL[row.scopeType]}</T>
          </p>
        </div>
        <Badge
          variant="outline"
          className={
            row.status === "active"
              ? "whitespace-nowrap border-success/40 bg-success/10 text-success"
              : "whitespace-nowrap text-muted-foreground"
          }
        >
          <T>{STATUS_LABEL[row.status]}</T>
        </Badge>
      </div>
      <dl className="mt-3 grid gap-1 text-sm">
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-muted-foreground">
            <T>{"Given"}</T>
          </dt>
          <dd>
            {row.grantedAt ? formatDate(row.grantedAt) : "—"}
            {row.grantedByName ? ` by ${row.grantedByName}` : ""}
          </dd>
        </div>
        {ended && (
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">
              <T>{"Ended"}</T>
            </dt>
            <dd className="min-w-0 break-words">
              {row.revokedAt ? formatDate(row.revokedAt) : "—"}
              {row.revokedByName ? ` by ${row.revokedByName}` : ""}
              {row.reason ? ` · ${row.reason}` : ""}
            </dd>
          </div>
        )}
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-muted-foreground">
            <T>{"Permissions"}</T>
          </dt>
          <dd>{row.permissions.length}</dd>
        </div>
      </dl>
    </li>
  );
}

/**
 * Owner view of who can act on each property, and the history of access given
 * and ended. Read-only: access changes through the Team page (assign, remove)
 * and team requests; the server decides every action.
 */
export function PropertyAccessView() {
  const t = useT();
  const { properties, loading: propertiesLoading } = useProperties();
  const [propertyId, setPropertyId] = useState("");
  const [rows, setRows] = useState<AccessRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!propertyId && properties.length) setPropertyId(properties[0]._id);
  }, [properties, propertyId]);

  useEffect(() => {
    if (!propertyId) return;
    let cancelled = false;
    setLoading(true);
    fetch(`/api/v1/assignments?propertyId=${propertyId}`)
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as { data?: AccessRow[]; error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error || "Could not load access");
          setRows([]);
          return;
        }
        setRows(json.data ?? []);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(isUserFacingError(err) ? err.message : "Network error");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [propertyId]);

  const current = useMemo(
    () =>
      rows.filter(
        (r) => r.status === "active" || r.status === "pending" || r.status === "suspended",
      ),
    [rows],
  );
  const history = useMemo(() => rows.filter((r) => !current.includes(r)), [rows, current]);

  if (!propertiesLoading && properties.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
        <KeyRound className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <p className="mt-3 font-display text-lg">
          <T>{"No properties yet"}</T>
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          <T>{"Add a property first; who can manage it will show here."}</T>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="max-w-md space-y-1.5">
        <p className="text-sm font-medium">
          <T>{"Property"}</T>
        </p>
        <Select value={propertyId} onValueChange={setPropertyId}>
          <SelectTrigger aria-label={t("Property")}>
            <SelectValue
              placeholder={propertiesLoading ? "Loading properties…" : "Pick a property"}
            />
          </SelectTrigger>
          <SelectContent>
            {properties.map((p) => (
              <SelectItem key={p._id} value={p._id}>
                {p.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {error ? (
        <LoadError message={error} />
      ) : loading ? (
        <p className="text-muted-foreground">
          <T>{"Loading access…"}</T>
        </p>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="font-display text-lg">
              <T>{"Who has access now"}</T>
            </h2>
            {current.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                <T>
                  {
                    "Nobody else has access. Assign team members from the Team page or the property's edit form."
                  }
                </T>
              </p>
            ) : (
              <ul className="grid gap-4 md:grid-cols-2">
                {current.map((r) => (
                  <AccessCard key={r.id} row={r} />
                ))}
              </ul>
            )}
          </section>
          <section className="space-y-3">
            <h2 className="font-display text-lg">
              <T>{"History"}</T>
            </h2>
            {history.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                <T>{"No access has ended on this property."}</T>
              </p>
            ) : (
              <ul className="grid gap-4 md:grid-cols-2">
                {history.map((r) => (
                  <AccessCard key={r.id} row={r} />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
