"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { type DataColumn, DataTable } from "@/components/common/DataTable";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n/client";
import type { ClientItem } from "./ClientPicker";
import { crmSend, useCrm, useCrmData } from "./crm-client";
import { Choice, day, Field, FormDialog, Pill, useAction } from "./crm-ui";

export const IDENTITY_LABELS: Record<string, string> = {
  verified: "Verified",
  pending: "Check started",
  failed: "Not verified",
  in_review: "Being reviewed",
  none: "Not checked",
};

/** Client files (buyers and would-be buyers) the person may see. */
export function ClientsView() {
  const crm = useCrm();
  const t = useT();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(timer);
  }, [q]);
  const list = useCrmData<ClientItem[]>(crm.api("/clients", { q: query || undefined }));
  const columns: DataColumn<ClientItem>[] = [
    {
      key: "name",
      header: t("Name"),
      cell: (c) => (
        <Link className="font-medium hover:underline" href={crm.href(`/clients/${c.id}`)}>
          {c.name}
          <span className="block text-xs font-normal text-muted-foreground">
            {[c.phones[0], c.email].filter(Boolean).join(" · ")}
          </span>
        </Link>
      ),
      sortValue: (c) => c.name,
    },
    {
      key: "kind",
      header: t("Kind"),
      cell: (c) => t(c.kind === "company" ? "Company" : "Person"),
      hideOnMobile: true,
    },
    {
      key: "identity",
      header: t("Identity"),
      cell: (c) => (
        <Pill
          status={c.identity === "pending" ? "started" : c.identity}
          label={IDENTITY_LABELS[c.identity] ?? c.identity}
        />
      ),
    },
    {
      key: "account",
      header: t("Account"),
      cell: (c) => t(c.hasAccount ? "Linked" : "No account"),
      hideOnMobile: true,
    },
    {
      key: "added",
      header: t("Added"),
      cell: (c) => day(c.createdAt),
      sortValue: (c) => c.createdAt ?? "",
      hideOnMobile: true,
    },
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Input
          className="w-full sm:w-64"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("Search name, phone or email")}
          aria-label={t("Search clients")}
        />
        <Button className="rounded-full sm:ml-auto" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" />
          <T>{"New client"}</T>
        </Button>
      </div>
      <DataTable
        rows={list.data ?? []}
        columns={columns}
        getRowId={(c) => c.id}
        loading={list.loading && !list.data}
        error={list.error}
        emptyTitle={t("No clients yet")}
        emptyDescription={t("A lead becomes a client file when you book or open one.")}
      />
      {adding && (
        <ClientDialog
          onClose={() => setAdding(false)}
          onSaved={(id) => {
            setAdding(false);
            router.push(crm.href(`/clients/${id}`));
          }}
        />
      )}
    </div>
  );
}

/** New client file, or edits to one (`client` given). */
export function ClientDialog({
  client,
  onClose,
  onSaved,
}: {
  client?: ClientItem;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const crm = useCrm();
  const { busy, run } = useAction();
  const [f, setF] = useState({
    kind: client?.kind ?? "person",
    name: client?.name ?? "",
    phone: client?.phones[0] ?? "",
    email: client?.email ?? "",
    taxPin: client?.taxPin ?? "",
    companyRegNo: client?.companyRegNo ?? "",
    address: client?.address ?? "",
    tags: (client?.tags ?? []).join(", "),
    notes: client?.notes ?? "",
    kinName: client?.nextOfKin?.name ?? "",
    kinPhone: client?.nextOfKin?.phone ?? "",
    kinRelation: client?.nextOfKin?.relation ?? "",
  });
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [key]: e.target.value });
  return (
    <FormDialog
      open
      title={client ? "Edit client" : "New client"}
      description={client ? undefined : "A phone already on file opens that client instead."}
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(async () => {
          const body = {
            kind: f.kind,
            name: f.name,
            phone: f.phone,
            email: f.email,
            taxPin: f.taxPin,
            companyRegNo: f.companyRegNo,
            address: f.address,
            tags: f.tags
              .split(",")
              .map((x) => x.trim())
              .filter(Boolean),
            notes: f.notes,
            nextOfKin: f.kinName
              ? {
                  name: f.kinName,
                  phone: f.kinPhone || undefined,
                  relation: f.kinRelation || undefined,
                }
              : null,
          };
          if (client) {
            await crmSend(crm.api(`/clients/${client.id}`), body, "PUT");
            onSaved(client.id);
          } else {
            const saved = await crmSend<{ id: string }>(crm.api("/clients"), body);
            onSaved(saved.id);
          }
        }, "Client saved")
      }
    >
      <Field label="Kind">
        <Choice
          value={f.kind}
          onChange={(v) => setF({ ...f, kind: v as "person" })}
          options={[
            ["person", "Person"],
            ["company", "Company"],
          ]}
        />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={f.kind === "company" ? "Company name" : "Full name"}>
          <Input value={f.name} onChange={set("name")} />
        </Field>
        <Field label="Mobile number">
          <Input type="tel" value={f.phone} onChange={set("phone")} />
        </Field>
        <Field label="Email">
          <Input type="email" value={f.email} onChange={set("email")} />
        </Field>
        <Field label="KRA PIN">
          <Input value={f.taxPin} onChange={set("taxPin")} />
        </Field>
        {f.kind === "company" && (
          <Field label="Registration number">
            <Input value={f.companyRegNo} onChange={set("companyRegNo")} />
          </Field>
        )}
        <Field label="Postal or physical address" className="sm:col-span-2">
          <Input value={f.address} onChange={set("address")} />
        </Field>
        <Field label="Next of kin">
          <Input value={f.kinName} onChange={set("kinName")} />
        </Field>
        <Field label="Next of kin's phone">
          <Input type="tel" value={f.kinPhone} onChange={set("kinPhone")} />
        </Field>
        <Field label="Relationship">
          <Input value={f.kinRelation} onChange={set("kinRelation")} />
        </Field>
        <Field label="Tags" hint="Separate with commas">
          <Input value={f.tags} onChange={set("tags")} />
        </Field>
      </div>
      <Field label="Notes">
        <Textarea rows={3} value={f.notes} onChange={set("notes")} />
      </Field>
    </FormDialog>
  );
}
