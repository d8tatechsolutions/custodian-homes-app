"use client";

import { Check, Search, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { clientView } from "@/lib/crm/client-api";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { crmSend, useCrm } from "./crm-client";
import { Field } from "./crm-ui";

export type ClientItem = ReturnType<typeof clientView>;

export interface NewClient {
  name: string;
  phone: string;
  email: string;
}

export type PickedClient = { id: string; name: string } | { id: ""; client: NewClient } | null;

/** Find a client file by name or phone, or type a new one (found by phone first on save). */
export function ClientPicker({
  value,
  onChange,
  allowNew = true,
}: {
  value: PickedClient;
  onChange: (value: PickedClient) => void;
  allowNew?: boolean;
}) {
  const t = useT();
  const crm = useCrm();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<ClientItem[]>([]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<NewClient>({ name: "", phone: "", email: "" });

  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) {
      setRows([]);
      return;
    }
    const timer = setTimeout(() => {
      crmSend<ClientItem[]>(crm.api("/clients", { q: text }), undefined, "GET")
        .then((list) => setRows(list.slice(0, 8)))
        .catch(() => setRows([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [q, crm]);

  useEffect(() => {
    if (adding) onChange({ id: "", client: draft });
    // Only the typed details change the choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, adding]);

  if (adding) {
    return (
      <div className="space-y-3 rounded-xl border border-border p-3">
        <Field label="Full name">
          <Input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </Field>
        <Field label="Mobile number" hint="With the country code, for example +254 712 345 678">
          <Input
            type="tel"
            value={draft.phone}
            onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
          />
        </Field>
        <Field label="Email (optional)">
          <Input
            type="email"
            value={draft.email}
            onChange={(e) => setDraft({ ...draft, email: e.target.value })}
          />
        </Field>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setAdding(false);
            onChange(null);
          }}
        >
          <T>{"Choose an existing client instead"}</T>
        </Button>
      </div>
    );
  }

  const chosen = value?.id ? value : null;
  return (
    <div className="space-y-2">
      {chosen && "name" in chosen && (
        <p className="flex items-center gap-2 text-sm">
          <Check className="h-4 w-4 text-success" />
          <span className="font-medium">{chosen.name}</span>
        </p>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("Search by name or phone")}
          aria-label={t("Search clients")}
        />
      </div>
      {rows.length > 0 && (
        <ul className="max-h-48 overflow-y-auto rounded-xl border border-border">
          {rows.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={cn(
                  "flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-muted",
                  chosen?.id === c.id && "bg-muted",
                )}
                onClick={() => {
                  onChange({ id: c.id, name: c.name });
                  setQ("");
                  setRows([]);
                }}
              >
                <span className="font-medium">{c.name}</span>
                <span className="text-xs text-muted-foreground">
                  {[c.phones[0], c.email].filter(Boolean).join(" · ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {allowNew && (
        <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>
          <UserPlus className="h-4 w-4" />
          <T>{"New client"}</T>
        </Button>
      )}
    </div>
  );
}

/** The chosen client's id, saving a new client file first. */
export async function clientIdOf(api: string, picked: PickedClient): Promise<string> {
  if (!picked) throw new Error("Choose the client");
  if ("name" in picked) return picked.id;
  const saved = await crmSend<{ id: string }>(api, {
    name: picked.client.name,
    phone: picked.client.phone,
    email: picked.client.email || undefined,
  });
  return saved.id;
}
