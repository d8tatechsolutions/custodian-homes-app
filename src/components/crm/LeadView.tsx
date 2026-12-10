"use client";

import { CalendarPlus, UserCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { LEAD_SOURCE_LABELS, LEAD_STAGE_LABELS, MANUAL_STAGES } from "@/lib/crm/lead-rules";
import type { LeadDetail } from "@/lib/crm/leads";
import { useT } from "@/lib/i18n/client";
import { crmSend, useCrm, useCrmData } from "./crm-client";
import {
  amountProps,
  Choice,
  day,
  dayTime,
  Facts,
  Field,
  Loading,
  money,
  Pill,
  Section,
  useAction,
} from "./crm-ui";
import { SCORE_LABELS } from "./LeadsView";
import { MeetingDialog } from "./OfficeView";

const NOTE_KINDS = [
  ["call", "Call"],
  ["whatsapp", "WhatsApp"],
  ["sms", "SMS"],
  ["email", "Email"],
  ["meeting", "Meeting"],
  ["note", "Note"],
] as const;

/** One lead: stage, score, facts, notes, follow-up and turning it into a client. */
export function LeadView({ id }: { id?: string }) {
  const crm = useCrm();
  const t = useT();
  const router = useRouter();
  const lead = useCrmData<LeadDetail>(id ? crm.api(`/leads/${id}`) : null);
  const { busy, run } = useAction();
  const [noteKind, setNoteKind] = useState("call");
  const [note, setNote] = useState("");
  const [lostReason, setLostReason] = useState("");
  const [visit, setVisit] = useState(false);
  if (lead.error) return <LoadError message={lead.error} />;
  if (!lead.data || !id) return <Loading />;
  const l = lead.data;
  const url = crm.api(`/leads/${id}`);
  const update = (body: Record<string, unknown>, done = "Saved") =>
    run(async () => {
      await crmSend(url, { action: "update", ...body });
      lead.reload();
    }, done);
  const agents = crm.me.team.filter((m) => m.title === "sales");
  const closed = l.stage === "won" || l.stage === "booked";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl">{l.name}</h2>
          <p className="text-sm text-muted-foreground">
            {[l.phone, l.email, l.projectName].filter(Boolean).join(" · ")}
          </p>
          {l.alsoIn.map((a, i) => (
            <p key={i} className="text-xs text-warning">
              {t("Also in {project} · {stage} · {agent}", {
                project: a.projectName,
                stage: t(LEAD_STAGE_LABELS[a.stage as keyof typeof LEAD_STAGE_LABELS] ?? a.stage),
                agent: a.agentName || "—",
              })}
            </p>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {crm.can("meetings_manage") && (
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => setVisit(true)}
            >
              <CalendarPlus className="h-4 w-4" />
              <T>{"Book a site visit"}</T>
            </Button>
          )}
          {l.clientId ? (
            <Button asChild size="sm" variant="outline" className="rounded-full">
              <Link href={crm.href(`/clients/${l.clientId}`)}>
                <T>{"Open client file"}</T>
              </Link>
            </Button>
          ) : (
            (crm.can("leads_work") || crm.me.kind === "broker") && (
              <Button
                size="sm"
                className="rounded-full"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const { clientId } = await crmSend<{ clientId: string }>(url, {
                      action: "to_client",
                    });
                    router.push(crm.href(`/clients/${clientId}`));
                  }, "Client file made")
                }
              >
                <UserCheck className="h-4 w-4" />
                <T>{"Make a client file"}</T>
              </Button>
            )
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Section title="Where it stands">
          <div className="space-y-3">
            <Field label="Stage">
              {closed ? (
                <p className="text-sm">{t(LEAD_STAGE_LABELS[l.stage])}</p>
              ) : (
                <Choice
                  value={l.stage}
                  onChange={(stage) =>
                    stage === "lost" ? setLostReason(" ") : void update({ stage })
                  }
                  options={MANUAL_STAGES.map((s) => [s, LEAD_STAGE_LABELS[s]] as const)}
                />
              )}
            </Field>
            {lostReason && (
              <div className="space-y-2 rounded-xl border border-border p-3">
                <Field label="Why was it lost?">
                  <Input
                    value={lostReason.trim()}
                    onChange={(e) => setLostReason(e.target.value || " ")}
                  />
                </Field>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void update({ stage: "lost", lostReason: lostReason.trim() }).then(() =>
                        setLostReason(""),
                      )
                    }
                  >
                    <T>{"Mark lost"}</T>
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setLostReason("")}>
                    <T>{"Cancel"}</T>
                  </Button>
                </div>
              </div>
            )}
            <Field
              label="Score"
              hint={t(
                "Automatic: {score}. Site visit, deposit ready, budget and recent contact count.",
                {
                  score: t(SCORE_LABELS[l.automaticScore]),
                },
              )}
            >
              <Choice
                value={l.scoreOverride || "auto"}
                onChange={(v) => void update({ scoreOverride: v === "auto" ? "" : v })}
                options={[
                  ["auto", "Automatic"],
                  ["hot", "Hot"],
                  ["warm", "Warm"],
                  ["cold", "Cold"],
                ]}
              />
            </Field>
            {(
              [
                ["siteVisitAttended", "Came to a site visit"],
                ["budgetConfirmed", "Budget confirmed"],
                ["depositReady", "Deposit ready"],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                htmlFor={`crm-fact-${key}`}
                className="flex items-center justify-between gap-3 text-sm"
              >
                <T>{label}</T>
                <Switch
                  id={`crm-fact-${key}`}
                  checked={l.facts[key]}
                  onCheckedChange={(v) => void update({ facts: { [key]: v } })}
                />
              </label>
            ))}
            <Field label="Next follow-up">
              <Input
                type="datetime-local"
                defaultValue={l.nextFollowUpAt ? l.nextFollowUpAt.slice(0, 16) : ""}
                onBlur={(e) =>
                  void update({
                    nextFollowUpAt: e.target.value ? new Date(e.target.value).toISOString() : null,
                  })
                }
              />
            </Field>
            {crm.can("leads_all") && crm.me.kind !== "broker" && agents.length > 0 && (
              <Field label="Agent">
                <Choice
                  value={l.assignedToUserId || "none"}
                  onChange={(v) =>
                    void update({ assignedToUserId: v === "none" ? "" : v }, "Lead reassigned")
                  }
                  options={[["none", "No agent"], ...agents.map((a) => [a.id, a.name] as const)]}
                />
              </Field>
            )}
          </div>
        </Section>

        <Section title="Details">
          <Facts
            rows={[
              ["Score", <Pill key="s" status={l.score} label={SCORE_LABELS[l.score]} />],
              [
                "Source",
                `${t(LEAD_SOURCE_LABELS[l.source])}${l.campaignName ? ` · ${l.campaignName}` : ""}`,
              ],
              ["Agent", l.assignedToName || "—"],
              ["Broker", l.brokerName || "—"],
              ["Registered by", l.registeredByName || "—"],
              ["Credit until", day(l.creditUntil)],
              ["Last contact", dayTime(l.lastContactAt)],
              ["Added", day(l.createdAt)],
              ["Offers and news", l.marketingConsent ? t("Agreed") : t("Not agreed")],
            ]}
          />
          <InterestForm lead={l} onSave={(interest) => void update({ interest })} busy={busy} />
        </Section>
      </div>

      <Section title="Contact log">
        {(crm.can("leads_work") || crm.me.kind === "broker") && (
          <form
            className="mb-4 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) return;
              void run(async () => {
                await crmSend(url, { action: "note", kind: noteKind, text: note.trim() });
                setNote("");
                lead.reload();
              }, "Saved");
            }}
          >
            <div className="flex flex-wrap gap-2">
              <Choice
                className="w-36"
                value={noteKind}
                onChange={setNoteKind}
                options={NOTE_KINDS}
                ariaLabel="Kind"
              />
              <Button type="submit" disabled={busy || !note.trim()}>
                <T>{"Add"}</T>
              </Button>
            </div>
            <Textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("What was said, what happens next")}
              aria-label={t("Note")}
            />
          </form>
        )}
        {l.notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>{"No contact yet."}</T>
          </p>
        ) : (
          <ul className="space-y-2">
            {[...l.notes].reverse().map((n, i) => (
              <li key={i} className="rounded-xl bg-muted/50 p-3 text-sm">
                <p className="whitespace-pre-wrap break-words">{n.text}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t(NOTE_KINDS.find(([k]) => k === n.kind)?.[1] ?? "Note")} · {n.byName || "—"} ·{" "}
                  {dayTime(n.at)}
                </p>
              </li>
            ))}
          </ul>
        )}
        {l.otherNotes.length > 0 && (
          <div className="mt-4 border-t border-border pt-3">
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              <T>{"Notes from other projects"}</T>
            </p>
            <ul className="space-y-1 text-sm">
              {l.otherNotes.map((n, i) => (
                <li key={i}>
                  <span className="text-muted-foreground">
                    {n.projectName} · {day(n.at)}:
                  </span>{" "}
                  {n.text}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      {visit && (
        <MeetingDialog
          initial={{
            kind: "site_visit",
            developmentId: l.developmentId,
            leadIds: [l.id],
            leadNames: [l.name],
          }}
          onClose={() => setVisit(false)}
          onSaved={() => {
            setVisit(false);
            lead.reload();
          }}
        />
      )}
    </div>
  );
}

function InterestForm({
  lead,
  onSave,
  busy,
}: {
  lead: LeadDetail;
  onSave: (interest: { unitType: string; budget: number }) => void;
  busy: boolean;
}) {
  const [unitType, setUnitType] = useState(lead.interest.unitType);
  const [budget, setBudget] = useState(lead.interest.budget ? String(lead.interest.budget) : "");
  const changed =
    unitType !== lead.interest.unitType || Number(budget || 0) !== lead.interest.budget;
  return (
    <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Field label="Interested in">
        <Input value={unitType} onChange={(e) => setUnitType(e.target.value)} />
      </Field>
      <Field label="Budget">
        <Input {...amountProps} value={budget} onChange={(e) => setBudget(e.target.value)} />
      </Field>
      <Button
        type="button"
        variant="outline"
        disabled={busy || !changed}
        onClick={() => onSave({ unitType, budget: Number(budget || 0) })}
      >
        <T>{"Save"}</T>
      </Button>
      {lead.interest.budget > 0 && !changed && (
        <p className="text-xs text-muted-foreground sm:col-span-3">{money(lead.interest.budget)}</p>
      )}
    </div>
  );
}
