"use client";

import { Search } from "lucide-react";
import { useState } from "react";
import { T } from "@/components/i18n/T";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isUserFacingError } from "@/lib/public-error";
import { roleLabel } from "@/lib/role-labels";

interface Found {
  id: string;
  name: string;
  role: string;
  isActive: boolean;
  userCode: string;
}

/** Codes look like C7K2M9Q: "C" and six letters or digits (no I or O). */
const CODE = /^C[0-9A-HJ-NP-Z]{6}$/;

/**
 * System admin: find any account by its user code (shown in each person's
 * Settings), across every page of the users list. The server limits and audits
 * every lookup.
 */
export function UserCodeLookup() {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<Found | null | "none">(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const normalized = code.trim().toUpperCase();
  const valid = CODE.test(normalized);

  const lookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) {
      setError("A user code is C followed by six letters or digits, like C7K2M9Q.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/users/lookup?code=${encodeURIComponent(normalized)}`);
      const json = (await res.json().catch(() => ({}))) as { data?: Found[]; error?: string };
      if (!res.ok) throw new Error(json.error || "Could not look up that code");
      setResult(json.data?.[0] ?? "none");
    } catch (err) {
      setResult(null);
      setError(isUserFacingError(err) ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-soft">
      <form onSubmit={lookup} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1 space-y-1.5">
          <Label htmlFor="user-code">
            <T>{"Find an account by user code"}</T>
          </Label>
          <Input
            id="user-code"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setResult(null);
              setError(null);
            }}
            placeholder="C7K2M9Q"
            maxLength={7}
            autoComplete="off"
            className="font-mono uppercase"
          />
        </div>
        <Button
          type="submit"
          variant="outline"
          className="rounded-full"
          disabled={busy || !normalized}
        >
          <Search className="h-4 w-4" />
          <T>{"Find"}</T>
        </Button>
      </form>
      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
      {result === "none" && (
        <p className="mt-3 text-sm text-muted-foreground">
          <T>{"No account has that code."}</T>
        </p>
      )}
      {result && result !== "none" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-muted/40 px-3 py-2 text-sm">
          <span className="font-medium">{result.name || "No name"}</span>
          <span className="font-mono text-xs text-muted-foreground">{result.userCode}</span>
          <Badge variant="secondary">
            <T>{roleLabel(result.role) ?? ""}</T>
          </Badge>
          <Badge
            variant="outline"
            className={
              result.isActive
                ? "border-success/40 bg-success/10 text-success"
                : "text-muted-foreground"
            }
          >
            <T>{result.isActive ? "Active" : "Inactive"}</T>
          </Badge>
        </div>
      )}
    </section>
  );
}
