"use client";

import { Building, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ProjectCard } from "@/components/developments/ProjectCard";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { useProperties } from "@/hooks/use-properties";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

export interface Instalment {
  number: number;
  dueDate: string | null;
  amount: number;
  paidAmount: number;
  payments: { amount: number; paidOn: string | null; method: string; reference: string }[];
}

export interface Project {
  id: string;
  propertyId: string;
  name: string;
  description: string;
  location: string;
  photos: string[];
  expectedCompletion: string | null;
  status: "draft" | "selling" | "completed" | "handed_over";
  deposit: { kind: "fixed" | "percent"; value: number };
  plan: { instalments: number; everyMonths: number };
  checkReasons: { code: string; field?: string }[];
  handoverOfferedTo: string;
  units: {
    unitId: string;
    name: string;
    occupied: boolean;
    price: number | null;
    saleStatus: string | null;
  }[];
  reservations: {
    id: string;
    unitId: string;
    unitName: string;
    buyerName: string;
    buyerContact: string;
    status: string;
    price: number;
    message: string;
    brokerName: string;
    depositAmount: number;
    instalments: Instalment[];
    createdAt: string | null;
  }[];
  brokers: { brokerUserId: string; name: string; commissionPercent: number }[];
  updates: {
    id: string;
    title: string;
    body: string;
    photos: string[];
    createdAt: string | null;
  }[];
}

export async function postJson(url: string, body: unknown, method = "POST") {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(json.error || "Something went wrong") as Error & {
      reasons?: { code: string; field?: string }[];
    };
    error.reasons = json.reasons;
    throw error;
  }
  return json;
}

/** A developer's projects (decision 2026-12-03). */
export function DevelopmentsPanel() {
  const t = useT();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/developments", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(json.data)) setProjects(json.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          <T>
            {
              "Build the property first (Portfolio, New property, then its blocks and units). Then make it a project here: set prices, publish it on the Marketplace, confirm reservations and record payments."
            }
          </T>
        </p>
        <Button className="rounded-full" onClick={() => setCreating(true)}>
          <Plus className="mr-1 h-4 w-4" />
          <T>{"New project"}</T>
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">
          <T>{"Loading…"}</T>
        </p>
      ) : projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center">
          <Building className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-2 text-sm text-muted-foreground">
            <T>{"No projects yet."}</T>
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {projects.map((p) => (
            <ProjectCard key={p.id} project={p} onChanged={load} />
          ))}
        </div>
      )}

      {creating && (
        <NewProjectDialog
          existing={projects.map((p) => p.propertyId)}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            toast.success(t("Project created. Set the prices next."));
            void load();
          }}
        />
      )}
    </div>
  );
}

function NewProjectDialog({
  existing,
  onClose,
  onCreated,
}: {
  existing: string[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const t = useT();
  const { user } = useAuth();
  const { properties } = useProperties();
  const own = useMemo(
    () => properties.filter((p) => p.ownerId === user?.id && !existing.includes(p._id)),
    [properties, user?.id, existing],
  );
  const [form, setForm] = useState({
    propertyId: "",
    name: "",
    description: "",
    expectedCompletion: "",
    depositKind: "percent" as "percent" | "fixed",
    depositValue: "10",
    instalments: "12",
    everyMonths: "1",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (!form.propertyId) return setError(t("Choose a property"));
    if (form.name.trim().length < 3) return setError(t("Give the project a name"));
    setSaving(true);
    setError("");
    try {
      await postJson("/api/v1/developments", {
        propertyId: form.propertyId,
        name: form.name.trim(),
        description: form.description.trim(),
        expectedCompletion: form.expectedCompletion || null,
        deposit: { kind: form.depositKind, value: Number(form.depositValue) },
        plan: { instalments: Number(form.instalments), everyMonths: Number(form.everyMonths) },
      });
      onCreated();
    } catch (err) {
      setError(isUserFacingError(err) ? t(err.message) : t("Could not create the project"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            <T>{"New project"}</T>
          </DialogTitle>
          <DialogDescription>
            <T>{"Turn one of your properties into a project for sale."}</T>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t("Property")}</Label>
            <Select
              value={form.propertyId}
              onValueChange={(v) => {
                const p = own.find((x) => x._id === v);
                setForm({ ...form, propertyId: v, name: form.name || p?.title || "" });
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("Choose a property")} />
              </SelectTrigger>
              <SelectContent>
                {own.map((p) => (
                  <SelectItem key={p._id} value={p._id}>
                    {p.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="dev-name">{t("Project name")}</Label>
            <Input
              id="dev-name"
              value={form.name}
              maxLength={150}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="dev-desc">{t("Description")}</Label>
            <Textarea
              id="dev-desc"
              value={form.description}
              maxLength={5000}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="dev-done">{t("Expected completion")}</Label>
            <Input
              id="dev-done"
              type="date"
              value={form.expectedCompletion}
              onChange={(e) => setForm({ ...form, expectedCompletion: e.target.value })}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>{t("Booking deposit")}</Label>
              <Select
                value={form.depositKind}
                onValueChange={(v) => setForm({ ...form, depositKind: v as "percent" | "fixed" })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="percent">{t("Percentage of the price")}</SelectItem>
                  <SelectItem value="fixed">{t("Fixed amount (KES)")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="dev-dep">
                {t(form.depositKind === "percent" ? "Percent" : "Amount (KES)")}
              </Label>
              <Input
                id="dev-dep"
                type="number"
                inputMode="decimal"
                min={0}
                value={form.depositValue}
                onChange={(e) => setForm({ ...form, depositValue: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dev-n">{t("Instalments after the deposit")}</Label>
              <Input
                id="dev-n"
                type="number"
                inputMode="numeric"
                min={1}
                max={120}
                value={form.instalments}
                onChange={(e) => setForm({ ...form, instalments: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dev-every">{t("Every (months)")}</Label>
              <Input
                id="dev-every"
                type="number"
                inputMode="numeric"
                min={1}
                max={12}
                value={form.everyMonths}
                onChange={(e) => setForm({ ...form, everyMonths: e.target.value })}
              />
            </div>
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={saving} onClick={onClose}>
            <T>{"Cancel"}</T>
          </Button>
          <Button disabled={saving} onClick={() => void submit()}>
            <T>{"Create project"}</T>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
