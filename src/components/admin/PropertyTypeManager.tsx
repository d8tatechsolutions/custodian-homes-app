"use client";

import { Layers, Loader2, ToggleLeft, ToggleRight } from "lucide-react";
import type { FormEvent } from "react";
import { useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { usePropertyTypeMutations, usePropertyTypes } from "@/hooks/use-property-types";
import { useT } from "@/lib/i18n/client";
import {
  PROPERTY_SETUP_LABELS,
  PROPERTY_SETUPS,
  type PropertySetup,
  propertyTypeSetup,
} from "@/lib/property-types";
import { isUserFacingError } from "@/lib/public-error";
import { matchesQuery } from "@/lib/search";

const errorText = (error: unknown) =>
  isUserFacingError(error) ? error.message : "Something went wrong";

export const PropertyTypeManager = () => {
  const t = useT();
  const { types, loading, refetch } = usePropertyTypes({ all: true });
  const { createType, updateType, pending } = usePropertyTypeMutations();

  const [label, setLabel] = useState("");
  const [setup, setSetup] = useState<PropertySetup>("building");
  const [query, setQuery] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");

  const visibleTypes = types.filter((type) => matchesQuery(query, type.label, type.key));

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) return;
    try {
      await createType(trimmed, setup);
      toast.success(t("Property type added"), { description: trimmed });
      setLabel("");
      refetch();
    } catch (error) {
      toast.error(t("Could not add property type"), { description: t(errorText(error)) });
    }
  };

  const handleRename = async (id: string) => {
    const trimmed = editLabel.trim();
    if (!trimmed) return;
    try {
      await updateType(id, { label: trimmed });
      toast.success(t("Property type renamed"));
      setEditId(null);
      setEditLabel("");
      refetch();
    } catch (error) {
      toast.error(t("Could not rename property type"), { description: t(errorText(error)) });
    }
  };

  const handleSetup = async (id: string, next: PropertySetup) => {
    try {
      await updateType(id, { setup: next });
      toast.success(t("Setup changed"));
      refetch();
    } catch (error) {
      toast.error(t("Could not update property type"), { description: t(errorText(error)) });
    }
  };

  const handleToggle = async (id: string, active: boolean) => {
    try {
      await updateType(id, { active });
      toast.success(active ? t("Property type activated") : t("Property type deactivated"));
      refetch();
    } catch (error) {
      toast.error(t("Could not update property type"), { description: t(errorText(error)) });
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-3 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard label="Property types" value={loading ? "…" : types.length} icon={Layers} />
        <StatCard
          label="Active"
          value={loading ? "…" : types.filter((t) => t.active).length}
          icon={ToggleRight}
        />
        <StatCard
          label="Inactive"
          value={loading ? "…" : types.filter((t) => !t.active).length}
          icon={ToggleLeft}
        />
      </div>

      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-border bg-card p-6 shadow-soft"
      >
        <h3 className="font-display text-lg font-semibold">
          <T>{"Add a property type"}</T>
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          <T>
            {
              "New types become available to every property form across the platform. The setup decides the tools a new property of this type opens with: floors of homes, one house, a group of houses, or shops and offices."
            }
          </T>
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1 space-y-2">
            <Label htmlFor="new-property-type">
              <T>{"Name"}</T>
            </Label>
            <Input
              id="new-property-type"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t("e.g. Townhouse")}
            />
          </div>
          <div className="w-full space-y-2 sm:w-56">
            <Label htmlFor="new-property-type-setup">
              <T>{"Setup"}</T>
            </Label>
            <Select value={setup} onValueChange={(val) => setSetup(val as PropertySetup)}>
              <SelectTrigger id="new-property-type-setup">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROPERTY_SETUPS.map((option) => (
                  <SelectItem key={option} value={option}>
                    <T>{PROPERTY_SETUP_LABELS[option]}</T>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" className="rounded-full" disabled={pending || !label.trim()}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            <T>{"Add type"}</T>
          </Button>
        </div>
      </form>

      <div className="rounded-2xl border border-border bg-card shadow-soft">
        <div className="border-b border-border p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-lg font-semibold">
                <T>{"Property types"}</T>
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                <T>
                  {
                    "Rename a type without affecting existing properties, or deactivate one to hide it from new listings."
                  }
                </T>
              </p>
            </div>
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder={t("Search types…")}
              className="w-full sm:w-56"
            />
          </div>
        </div>
        <div className="divide-y divide-border">
          {loading ? (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> <T>{"Loading property types…"}</T>
            </div>
          ) : types.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              <T>{"No property types yet."}</T>
            </p>
          ) : visibleTypes.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              <T>{"No types match your search."}</T>
            </p>
          ) : (
            visibleTypes.map((type) => (
              <div
                key={type.id}
                className="flex flex-wrap items-center justify-between gap-4 p-4 sm:px-6"
              >
                <div className="min-w-[180px] flex-1">
                  {editId === type.id ? (
                    <div className="flex items-center gap-2">
                      <Input
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleRename(type.id);
                          if (e.key === "Escape") setEditId(null);
                        }}
                      />
                      <Button
                        size="sm"
                        className="rounded-full"
                        onClick={() => handleRename(type.id)}
                      >
                        <T>{"Save"}</T>
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="rounded-full"
                        onClick={() => setEditId(null)}
                      >
                        <T>{"Cancel"}</T>
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="font-medium">
                        <T>{type.label ?? ""}</T>
                      </span>
                      <span className="text-xs text-muted-foreground">{type.key}</span>
                      {!type.active && (
                        <Badge variant="outline" className="text-muted-foreground">
                          <T>{"Inactive"}</T>
                        </Badge>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <Select
                    value={propertyTypeSetup(type.key, type.setup)}
                    disabled={pending}
                    onValueChange={(val) => handleSetup(type.id, val as PropertySetup)}
                  >
                    <SelectTrigger
                      className="h-8 w-48"
                      aria-label={t("Setup of {name}", { name: type.label })}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PROPERTY_SETUPS.map((option) => (
                        <SelectItem key={option} value={option}>
                          <T>{PROPERTY_SETUP_LABELS[option]}</T>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="rounded-full"
                    onClick={() => {
                      setEditId(type.id);
                      setEditLabel(type.label);
                    }}
                  >
                    <T>{"Rename"}</T>
                  </Button>
                  <div className="flex items-center gap-2">
                    <Label htmlFor={`active-${type.id}`} className="text-xs text-muted-foreground">
                      <T>{"Active"}</T>
                    </Label>
                    <Switch
                      id={`active-${type.id}`}
                      checked={type.active}
                      disabled={pending}
                      onCheckedChange={(checked) => handleToggle(type.id, checked)}
                    />
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
