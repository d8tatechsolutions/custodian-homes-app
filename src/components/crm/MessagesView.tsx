"use client";

import { Send, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LEAD_STAGE_LABELS } from "@/lib/crm/lead-rules";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { crmSend, useCrm, useCrmData } from "./crm-client";
import { Choice, dayTime, Field, FormDialog, Loading, Pill, Section, useAction } from "./crm-ui";

interface BulkMessage {
  id: string;
  channel: "email" | "sms";
  purpose: "marketing" | "service";
  subject: string;
  body: string;
  status: string;
  createdAt: string;
  total: number;
  sent: number;
  failed: number;
  queued: number;
}

interface Template {
  id: string;
  name: string;
  channel: "email" | "sms";
  subject: string;
  body: string;
}

const SMS_LIMIT = 160;

/** Bulk email and SMS to leads or buyers (consent and opt-outs respected), with templates. */
export function MessagesView() {
  const crm = useCrm();
  const t = useT();
  const sent = useCrmData<BulkMessage[]>(crm.api("/messages"));
  const templates = useCrmData<Template[]>(crm.api("/templates"));
  const { busy, run } = useAction();
  const [f, setF] = useState({
    channel: "email" as "email" | "sms",
    purpose: "marketing" as "marketing" | "service",
    who: "leads" as "leads" | "buyers",
    project: "all",
    stage: "all",
    subject: "",
    body: "",
  });
  const [preview, setPreview] = useState<{
    count: number;
    skipped: number;
    smsOff: boolean;
  } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [templateName, setTemplateName] = useState("");

  const audience = {
    who: f.who,
    developmentId: f.project === "all" ? undefined : f.project,
    stages: f.who === "leads" && f.stage !== "all" ? [f.stage] : undefined,
  };
  const audienceKey = JSON.stringify([f.channel, f.purpose, audience]);
  useEffect(() => {
    let alive = true;
    setPreview(null);
    crmSend<{ count: number; skipped: number; smsOff: boolean }>(crm.api("/messages/preview"), {
      channel: f.channel,
      purpose: f.purpose,
      audience,
    })
      .then((p) => alive && setPreview(p))
      .catch(() => alive && setPreview(null));
    return () => {
      alive = false;
    };
    // The audience is read from its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceKey, crm]);

  const ready =
    f.body.trim().length >= 2 &&
    (f.channel === "sms" || f.subject.trim()) &&
    (preview?.count ?? 0) > 0 &&
    !preview?.smsOff;

  return (
    <div className="space-y-5">
      <Section
        title="New message"
        description="Marketing goes only to people who agreed to it; anyone who opted out is skipped. Every message carries an opt-out link."
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Send by">
            <Choice
              value={f.channel}
              onChange={(v) => setF({ ...f, channel: v as "email" })}
              options={[
                ["email", "Email"],
                ["sms", "SMS"],
              ]}
            />
          </Field>
          <Field label="Kind">
            <Choice
              value={f.purpose}
              onChange={(v) => setF({ ...f, purpose: v as "marketing" })}
              options={[
                ["marketing", "Offers and news (needs consent)"],
                ["service", "Service notice to buyers"],
              ]}
            />
          </Field>
          <Field label="To">
            <Choice
              value={f.who}
              onChange={(v) => setF({ ...f, who: v as "leads" })}
              options={[
                ["leads", "Leads"],
                ["buyers", "Buyers"],
              ]}
            />
          </Field>
          <Field label="Project">
            <Choice
              value={f.project}
              onChange={(v) => setF({ ...f, project: v })}
              options={[
                ["all", "All projects"],
                ...crm.me.projects.map((p) => [p.id, p.name] as const),
              ]}
            />
          </Field>
          {f.who === "leads" && (
            <Field label="Stage">
              <Choice
                value={f.stage}
                onChange={(v) => setF({ ...f, stage: v })}
                options={[
                  ["all", "Any stage"],
                  ...Object.entries(LEAD_STAGE_LABELS).map(([k, v]) => [k, v] as const),
                ]}
              />
            </Field>
          )}
          {(templates.data ?? []).filter((x) => x.channel === f.channel).length > 0 && (
            <Field label="Start from a template">
              <Choice
                value=""
                placeholder="Choose a template"
                onChange={(id) => {
                  const tpl = templates.data?.find((x) => x.id === id);
                  if (tpl) setF({ ...f, subject: tpl.subject, body: tpl.body });
                }}
                options={(templates.data ?? [])
                  .filter((x) => x.channel === f.channel)
                  .map((x) => [x.id, x.name] as const)}
              />
            </Field>
          )}
        </div>
        <div className="mt-3 space-y-3">
          {f.channel === "email" && (
            <Field label="Subject">
              <Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} />
            </Field>
          )}
          <Field label="Message" hint="{name} and {project} are filled in for each person.">
            <Textarea
              rows={6}
              value={f.body}
              onChange={(e) => setF({ ...f, body: e.target.value })}
            />
          </Field>
          {f.channel === "sms" && (
            <p
              className={cn(
                "text-xs",
                f.body.length > SMS_LIMIT ? "text-warning" : "text-muted-foreground",
              )}
            >
              {t("{count} characters; longer texts are sent as several SMS.", {
                count: f.body.length,
              })}
            </p>
          )}
          <p className="text-sm">
            {preview === null
              ? t("Counting…")
              : preview.smsOff
                ? t("SMS is not switched on yet.")
                : preview.count === 1
                  ? t("Goes to 1 person; {skipped} skipped (no consent or opted out).", {
                      skipped: preview.skipped,
                    })
                  : t("Goes to {count} people; {skipped} skipped (no consent or opted out).", {
                      count: preview.count,
                      skipped: preview.skipped,
                    })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!ready || busy} onClick={() => setConfirm(true)}>
              <Send className="h-4 w-4" />
              <T>{"Send"}</T>
            </Button>
            <Button
              variant="outline"
              disabled={f.body.trim().length < 2}
              onClick={() => setSaving(true)}
            >
              <T>{"Save as template"}</T>
            </Button>
          </div>
        </div>
      </Section>

      <Section title="Sent and sending">
        {sent.error ? (
          <LoadError message={sent.error} />
        ) : !sent.data ? (
          <Loading />
        ) : sent.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>{"No messages yet."}</T>
          </p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {sent.data.map((m) => (
              <li key={m.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="font-medium">{m.subject || m.body.slice(0, 60)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {[
                      t(m.channel === "sms" ? "SMS" : "Email"),
                      dayTime(m.createdAt),
                      t("{sent} of {total} sent", { sent: m.sent, total: m.total }),
                      m.failed ? t("{failed} failed", { failed: m.failed }) : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <Pill
                    status={m.status === "done" ? "sent" : m.status}
                    label={
                      m.status === "done"
                        ? "Sent"
                        : m.status === "cancelled"
                          ? "Stopped"
                          : "Sending"
                    }
                  />
                  {m.queued > 0 && m.status !== "cancelled" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await crmSend(crm.api(`/messages/${m.id}`), undefined, "DELETE");
                          sent.reload();
                        }, "Stopped")
                      }
                    >
                      <T>{"Stop"}</T>
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {(templates.data ?? []).length > 0 && (
        <Section title="Templates">
          <ul className="divide-y divide-border text-sm">
            {(templates.data ?? []).map((tpl) => (
              <li key={tpl.id} className="flex items-center justify-between gap-2 py-1.5">
                <span>
                  {tpl.name}{" "}
                  <span className="text-xs text-muted-foreground">
                    · {t(tpl.channel === "sms" ? "SMS" : "Email")}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t("Delete")}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await crmSend(crm.api(`/templates/${tpl.id}`), undefined, "DELETE");
                      templates.reload();
                    }, "Deleted")
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <FormDialog
        open={confirm}
        title="Send this message?"
        description={
          preview?.count === 1
            ? t("It goes to 1 person over the next hours.")
            : t("It goes to {count} people in small batches over the next hours.", {
                count: preview?.count ?? 0,
              })
        }
        submitLabel="Send"
        busy={busy}
        onClose={() => setConfirm(false)}
        onSubmit={() =>
          void run(async () => {
            await crmSend(crm.api("/messages"), {
              channel: f.channel,
              purpose: f.purpose,
              subject: f.subject || undefined,
              body: f.body,
              audience,
            });
            setConfirm(false);
            setF({ ...f, subject: "", body: "" });
            sent.reload();
          }, "Message queued")
        }
      >
        <span />
      </FormDialog>
      <FormDialog
        open={saving}
        title="Save as template"
        busy={busy}
        onClose={() => setSaving(false)}
        onSubmit={() =>
          void run(async () => {
            await crmSend(crm.api("/templates"), {
              name: templateName,
              channel: f.channel,
              subject: f.subject || undefined,
              body: f.body,
            });
            setSaving(false);
            setTemplateName("");
            templates.reload();
          }, "Template saved")
        }
      >
        <Field label="Template name">
          <Input value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
        </Field>
      </FormDialog>
    </div>
  );
}
