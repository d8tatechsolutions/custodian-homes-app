"use client";

import { Pencil } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import type { BookingListItem } from "@/lib/crm/bookings";
import { LEAD_STAGE_LABELS } from "@/lib/crm/lead-rules";
import type { LeadListItem } from "@/lib/crm/leads";
import { useT } from "@/lib/i18n/client";
import { BOOKING_STATUS_LABELS } from "./BookingsView";
import type { ClientItem } from "./ClientPicker";
import { ClientDialog, IDENTITY_LABELS } from "./ClientsView";
import { useCrm, useCrmData } from "./crm-client";
import { day, Facts, Loading, money, Pill, Section } from "./crm-ui";

type ClientDetail = ClientItem & { bookings: BookingListItem[]; leads: LeadListItem[] };

/** A client file: details, their bookings and their enquiries. */
export function ClientView({ id }: { id?: string }) {
  const crm = useCrm();
  const t = useT();
  const client = useCrmData<ClientDetail>(id ? crm.api(`/clients/${id}`) : null);
  const [editing, setEditing] = useState(false);
  if (client.error) return <LoadError message={client.error} />;
  if (!client.data) return <Loading />;
  const c = client.data;
  const rows: [string, React.ReactNode][] = [
    ["Kind", t(c.kind === "company" ? "Company" : "Person")],
    ["Phone", c.phones.join(", ") || "—"],
    ["Email", c.email || "—"],
    ["KRA PIN", c.taxPin || "—"],
    [
      "Identity",
      <Pill
        key="i"
        status={c.identity === "pending" ? "started" : c.identity}
        label={IDENTITY_LABELS[c.identity] ?? c.identity}
      />,
    ],
    ["Account", t(c.hasAccount ? "Linked" : "No account")],
    ["Offers and news", t(c.marketingConsent ? "Agreed" : "Not agreed")],
  ];
  if (c.kind === "company") rows.push(["Registration number", c.companyRegNo || "—"]);
  if (c.address) rows.push(["Address", c.address]);
  if (c.nextOfKin)
    rows.push([
      "Next of kin",
      [c.nextOfKin.name, c.nextOfKin.relation, c.nextOfKin.phone].filter(Boolean).join(" · "),
    ]);
  if (c.creditUntil) rows.push(["Credit until", day(c.creditUntil)]);
  if (c.tags.length) rows.push(["Tags", c.tags.join(", ")]);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="font-display text-xl">{c.name}</h2>
        <Button
          size="sm"
          variant="outline"
          className="rounded-full"
          onClick={() => setEditing(true)}
        >
          <Pencil className="h-4 w-4" />
          <T>{"Edit"}</T>
        </Button>
      </div>
      <Section title="Details">
        <Facts rows={rows} />
        {c.notes && <p className="mt-3 whitespace-pre-wrap text-sm">{c.notes}</p>}
      </Section>
      <Section title="Bookings">
        {c.bookings.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>{"No bookings yet."}</T>
          </p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {c.bookings.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link className="font-medium hover:underline" href={crm.href(`/bookings/${b.id}`)}>
                  {b.unitName}{" "}
                  <span className="font-normal text-muted-foreground">· {b.projectName}</span>
                </Link>
                <span className="flex items-center gap-2">
                  {money(b.price)}
                  <Pill status={b.status} label={BOOKING_STATUS_LABELS[b.status] ?? b.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Enquiries">
        {c.leads.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>{"No enquiries."}</T>
          </p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {c.leads.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link className="hover:underline" href={crm.href(`/leads/${l.id}`)}>
                  {l.projectName} · {day(l.createdAt)}
                </Link>
                <span className="text-xs text-muted-foreground">
                  {t(LEAD_STAGE_LABELS[l.stage])} · {l.assignedToName || l.brokerName || "—"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {editing && (
        <ClientDialog
          client={c}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            client.reload();
          }}
        />
      )}
    </div>
  );
}
