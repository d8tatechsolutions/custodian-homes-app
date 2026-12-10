"use client";

import { CalendarPlus, Check, Plus, Printer, QrCode, UserPlus } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadError } from "@/components/common/LoadError";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { LobbyView, MeetingView, TaskView } from "@/lib/crm/office";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { crmSend, todayEat, useCrm, useCrmData } from "./crm-client";
import {
  Choice,
  day,
  dayTime,
  Field,
  FormDialog,
  Loading,
  Pill,
  Section,
  useAction,
} from "./crm-ui";

/** Who may host a meeting or a visitor: the developer and the sales team. */
function useHosts(): (readonly [string, string])[] {
  const crm = useCrm();
  return useMemo(
    () => [
      [crm.me.developerId, crm.isDeveloper ? "Me (developer)" : "The developer"] as const,
      ...crm.me.team.map((m) => [m.id, m.name] as const),
    ],
    [crm],
  );
}

/** Meetings and site visits, sales tasks and the front-desk lobby. */
export function OfficeView() {
  const crm = useCrm();
  const t = useT();
  const search = useSearchParams();
  const first = search.get("tab");
  const showLobby = crm.can("lobby_manage") || crm.isDeveloper;
  const [tab, setTab] = useState(
    first === "tasks" || first === "lobby" || first === "calendar" ? first : "calendar",
  );
  return (
    <Tabs value={tab} onValueChange={setTab} className="space-y-4">
      <TabsList className="flex-wrap">
        <TabsTrigger value="calendar">{t("Calendar")}</TabsTrigger>
        <TabsTrigger value="tasks">{t("Tasks")}</TabsTrigger>
        {showLobby && <TabsTrigger value="lobby">{t("Lobby")}</TabsTrigger>}
      </TabsList>
      <TabsContent value="calendar">
        <Calendar />
      </TabsContent>
      <TabsContent value="tasks">
        <Tasks />
      </TabsContent>
      {showLobby && (
        <TabsContent value="lobby">
          <Lobby />
        </TabsContent>
      )}
    </Tabs>
  );
}

function Calendar() {
  const crm = useCrm();
  const t = useT();
  const list = useCrmData<MeetingView[]>(crm.api("/meetings"));
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState<MeetingView | null>(null);
  const groups = useMemo(() => {
    const map = new Map<string, MeetingView[]>();
    for (const m of list.data ?? []) {
      const key = m.startsAt.slice(0, 10);
      map.set(key, [...(map.get(key) ?? []), m]);
    }
    return [...map.entries()];
  }, [list.data]);
  if (list.error) return <LoadError message={list.error} />;
  return (
    <div className="space-y-4">
      {crm.can("meetings_manage") && (
        <Button className="rounded-full" onClick={() => setAdding(true)}>
          <CalendarPlus className="h-4 w-4" />
          <T>{"New meeting or site visit"}</T>
        </Button>
      )}
      {!list.data ? (
        <Loading />
      ) : groups.length === 0 ? (
        <EmptyState
          title={t("Nothing booked")}
          description={t("Meetings and site visits for the coming weeks show here.")}
        />
      ) : (
        groups.map(([date, meetings]) => (
          <Section key={date} title={day(`${date}T12:00:00Z`)}>
            <ul className="divide-y divide-border">
              {meetings.map((m) => (
                <li
                  key={m.id}
                  className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {dayTime(m.startsAt)} ·{" "}
                      {m.kind === "site_visit" ? t("Site visit") : m.title || t("Meeting")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {[m.projectName, m.place, m.hostName].filter(Boolean).join(" · ")}
                    </p>
                    {m.pickup.place && (
                      <p className="text-xs text-muted-foreground">
                        {t("Pick-up: {place} at {time}", {
                          place: m.pickup.place,
                          time: dayTime(m.pickup.at),
                        })}
                      </p>
                    )}
                    {m.attendees.length > 0 && (
                      <p className="text-xs">
                        {m.attendees.map((a, i) => (
                          <span key={a.leadId || a.clientId || i}>
                            {i > 0 && ", "}
                            {a.leadId ? (
                              <Link
                                className="hover:underline"
                                href={crm.href(`/leads/${a.leadId}`)}
                              >
                                {a.name}
                              </Link>
                            ) : (
                              a.name
                            )}
                            {a.attendance !== "expected" &&
                              ` (${t(a.attendance === "attended" ? "came" : "no-show")})`}
                          </span>
                        ))}
                      </p>
                    )}
                    {m.outcome && <p className="mt-1 text-xs">{m.outcome}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Pill
                      status={
                        m.status === "planned"
                          ? "pending"
                          : m.status === "done"
                            ? "done"
                            : "cancelled"
                      }
                      label={
                        m.status === "planned"
                          ? "Planned"
                          : m.status === "done"
                            ? "Done"
                            : "Cancelled"
                      }
                    />
                    {m.status === "planned" &&
                      (crm.can("meetings_manage") || m.hostUserId === crm.me.userId) && (
                        <Button size="sm" variant="outline" onClick={() => setClosing(m)}>
                          <T>{"Record outcome"}</T>
                        </Button>
                      )}
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        ))
      )}
      {adding && (
        <MeetingDialog
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            list.reload();
          }}
        />
      )}
      {closing && (
        <CloseMeetingDialog
          meeting={closing}
          onClose={() => setClosing(null)}
          onSaved={() => {
            setClosing(null);
            list.reload();
          }}
        />
      )}
    </div>
  );
}

/** Books a meeting or a (group) site visit; used here and from a lead. */
export function MeetingDialog({
  initial,
  onClose,
  onSaved,
}: {
  initial?: {
    kind: "meeting" | "site_visit";
    developmentId?: string;
    leadIds?: string[];
    leadNames?: string[];
  };
  onClose: () => void;
  onSaved: () => void;
}) {
  const crm = useCrm();
  const t = useT();
  const hosts = useHosts();
  const { busy, run } = useAction();
  const [f, setF] = useState({
    kind: initial?.kind ?? "site_visit",
    developmentId: initial?.developmentId ?? crm.me.projects[0]?.id ?? "",
    title: "",
    date: todayEat(1),
    time: "10:00",
    place: "",
    pickupPlace: "",
    pickupTime: "09:00",
    hostUserId: crm.me.kind === "staff" ? crm.me.userId : crm.me.developerId,
    sendDirections: true,
  });
  const at = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`).toISOString();
  return (
    <FormDialog
      open
      title={f.kind === "site_visit" ? "Book a site visit" : "New meeting"}
      description={
        initial?.leadNames?.length
          ? t("With {names}", { names: initial.leadNames.join(", ") })
          : undefined
      }
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(async () => {
          await crmSend(crm.api("/meetings"), {
            kind: f.kind,
            developmentId: f.developmentId || undefined,
            title: f.title || undefined,
            startsAt: at(f.date, f.time),
            place: f.place || undefined,
            pickup:
              f.kind === "site_visit" && f.pickupPlace
                ? { place: f.pickupPlace, at: at(f.date, f.pickupTime) }
                : undefined,
            hostUserId: f.hostUserId,
            leadIds: initial?.leadIds,
            sendDirections: f.kind === "site_visit" ? f.sendDirections : undefined,
          });
          onSaved();
        }, "Booked")
      }
    >
      {!initial && (
        <Field label="Kind">
          <Choice
            value={f.kind}
            onChange={(v) => setF({ ...f, kind: v as "meeting" })}
            options={[
              ["site_visit", "Site visit"],
              ["meeting", "Meeting"],
            ]}
          />
        </Field>
      )}
      <Field label="Project">
        <Choice
          value={f.developmentId}
          onChange={(v) => setF({ ...f, developmentId: v })}
          options={crm.me.projects.map((p) => [p.id, p.name] as const)}
        />
      </Field>
      {f.kind === "meeting" && (
        <Field label="Title">
          <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date">
          <Input
            type="date"
            value={f.date}
            onChange={(e) => setF({ ...f, date: e.target.value })}
          />
        </Field>
        <Field label="Time (Nairobi)">
          <Input
            type="time"
            value={f.time}
            onChange={(e) => setF({ ...f, time: e.target.value })}
          />
        </Field>
      </div>
      <Field label="Place (optional)">
        <Input value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} />
      </Field>
      {f.kind === "site_visit" && (
        <>
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <Field label="Pick-up place (optional)">
              <Input
                value={f.pickupPlace}
                onChange={(e) => setF({ ...f, pickupPlace: e.target.value })}
              />
            </Field>
            <Field label="Pick-up time">
              <Input
                type="time"
                value={f.pickupTime}
                onChange={(e) => setF({ ...f, pickupTime: e.target.value })}
              />
            </Field>
          </div>
          {crm.me.switches.sms && (
            <label htmlFor="crm-send-directions" className="flex items-center gap-2 text-sm">
              <Switch
                id="crm-send-directions"
                checked={f.sendDirections}
                onCheckedChange={(v) => setF({ ...f, sendDirections: v })}
              />
              <T>{"Text the buyers the pick-up and the site's map pin"}</T>
            </label>
          )}
        </>
      )}
      <Field label="Host">
        <Choice
          value={f.hostUserId}
          onChange={(v) => setF({ ...f, hostUserId: v })}
          options={hosts}
        />
      </Field>
    </FormDialog>
  );
}

function CloseMeetingDialog({
  meeting,
  onClose,
  onSaved,
}: {
  meeting: MeetingView;
  onClose: () => void;
  onSaved: () => void;
}) {
  const crm = useCrm();
  const { busy, run } = useAction();
  const [status, setStatus] = useState<"done" | "cancelled">("done");
  const [outcome, setOutcome] = useState("");
  const [nextStep, setNextStep] = useState("");
  const [came, setCame] = useState<Record<string, boolean>>(
    Object.fromEntries(meeting.attendees.filter((a) => a.leadId).map((a) => [a.leadId, true])),
  );
  return (
    <FormDialog
      open
      title="Record outcome"
      description="Each lead who came gets a follow-up task for their agent the next morning."
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(async () => {
          await crmSend(crm.api(`/meetings/${meeting.id}`), {
            status,
            outcome: outcome || undefined,
            nextStep: nextStep || undefined,
            attendance:
              status === "done"
                ? Object.entries(came).map(([leadId, yes]) => ({
                    leadId,
                    attendance: yes ? "attended" : "no_show",
                  }))
                : undefined,
          });
          onSaved();
        }, "Saved")
      }
    >
      <Field label="Did it happen?">
        <Choice
          value={status}
          onChange={(v) => setStatus(v as "done")}
          options={[
            ["done", "Yes, it happened"],
            ["cancelled", "Cancelled"],
          ]}
        />
      </Field>
      {status === "done" &&
        meeting.attendees
          .filter((a) => a.leadId)
          .map((a) => (
            <label
              key={a.leadId}
              htmlFor={`crm-came-${a.leadId}`}
              className="flex items-center justify-between gap-3 text-sm"
            >
              {a.name}
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <T>{came[a.leadId] ? "Came" : "No-show"}</T>
                <Switch
                  id={`crm-came-${a.leadId}`}
                  checked={came[a.leadId]}
                  onCheckedChange={(v) => setCame({ ...came, [a.leadId]: v })}
                />
              </span>
            </label>
          ))}
      <Field label="Outcome">
        <Textarea rows={2} value={outcome} onChange={(e) => setOutcome(e.target.value)} />
      </Field>
      <Field label="Next step">
        <Input value={nextStep} onChange={(e) => setNextStep(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

function Tasks() {
  const crm = useCrm();
  const t = useT();
  const [status, setStatus] = useState<"open" | "done">("open");
  const [mine, setMine] = useState(!crm.can("tasks_manage"));
  const list = useCrmData<TaskView[]>(crm.api("/tasks", { status, mine }));
  const [adding, setAdding] = useState(false);
  const { busy, run } = useAction();
  if (list.error) return <LoadError message={list.error} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Choice
          className="w-36"
          value={status}
          onChange={(v) => setStatus(v as "open")}
          options={[
            ["open", "Open"],
            ["done", "Done"],
          ]}
          ariaLabel="Status"
        />
        {crm.can("tasks_manage") && (
          <label htmlFor="crm-tasks-mine" className="flex items-center gap-2 text-sm">
            <Switch id="crm-tasks-mine" checked={mine} onCheckedChange={setMine} />
            <T>{"Mine only"}</T>
          </label>
        )}
        <Button className="rounded-full sm:ml-auto" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" />
          <T>{"New task"}</T>
        </Button>
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <EmptyState title={t("No tasks")} />
      ) : (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
          {list.data.map((task) => (
            <li
              key={task.id}
              className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm"
            >
              <div className="min-w-0">
                <p
                  className={cn(
                    "font-medium",
                    task.status === "done" && "line-through text-muted-foreground",
                  )}
                >
                  {task.title}
                </p>
                {task.details && <p className="text-xs text-muted-foreground">{task.details}</p>}
                <p
                  className={cn(
                    "text-xs",
                    task.overdue ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {[task.assigneeName, task.dueAt ? dayTime(task.dueAt) : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="flex gap-2 text-xs">
                  {task.leadId && (
                    <Link
                      className="text-primary hover:underline"
                      href={crm.href(`/leads/${task.leadId}`)}
                    >
                      {t("Lead")}
                    </Link>
                  )}
                  {task.reservationId && (
                    <Link
                      className="text-primary hover:underline"
                      href={crm.href(`/bookings/${task.reservationId}`)}
                    >
                      {t("Booking")}
                    </Link>
                  )}
                  {task.clientId && (
                    <Link
                      className="text-primary hover:underline"
                      href={crm.href(`/clients/${task.clientId}`)}
                    >
                      {t("Client")}
                    </Link>
                  )}
                </p>
              </div>
              {task.status === "open" ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await crmSend(crm.api(`/tasks/${task.id}`), { status: "done" });
                      list.reload();
                    }, "Done")
                  }
                >
                  <Check className="h-4 w-4" />
                  <T>{"Done"}</T>
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await crmSend(crm.api(`/tasks/${task.id}`), { status: "open" });
                      list.reload();
                    }, "Reopened")
                  }
                >
                  <T>{"Reopen"}</T>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <TaskDialog
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            list.reload();
          }}
        />
      )}
    </div>
  );
}

function TaskDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const crm = useCrm();
  const hosts = useHosts();
  const { busy, run } = useAction();
  const [f, setF] = useState({
    title: "",
    details: "",
    assignee: crm.me.userId,
    date: todayEat(1),
    time: "09:00",
  });
  return (
    <FormDialog
      open
      title="New task"
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(async () => {
          await crmSend(crm.api("/tasks"), {
            title: f.title,
            details: f.details || undefined,
            assigneeUserId: crm.can("tasks_manage") ? f.assignee : undefined,
            dueAt: f.date ? new Date(`${f.date}T${f.time}:00+03:00`).toISOString() : null,
          });
          onSaved();
        }, "Task saved")
      }
    >
      <Field label="Task">
        <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </Field>
      <Field label="Details (optional)">
        <Textarea
          rows={2}
          value={f.details}
          onChange={(e) => setF({ ...f, details: e.target.value })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Due date">
          <Input
            type="date"
            value={f.date}
            onChange={(e) => setF({ ...f, date: e.target.value })}
          />
        </Field>
        <Field label="Time">
          <Input
            type="time"
            value={f.time}
            onChange={(e) => setF({ ...f, time: e.target.value })}
          />
        </Field>
      </div>
      {crm.can("tasks_manage") && (
        <Field label="For">
          <Choice
            value={f.assignee}
            onChange={(v) => setF({ ...f, assignee: v })}
            options={hosts}
          />
        </Field>
      )}
    </FormDialog>
  );
}

const LOBBY_LABELS = { waiting: "Waiting", with_staff: "With staff", served: "Served" } as const;

function Lobby() {
  const crm = useCrm();
  const t = useT();
  const hosts = useHosts();
  const list = useCrmData<LobbyView[]>(crm.api("/lobby"));
  const [adding, setAdding] = useState(false);
  const [qr, setQr] = useState(false);
  const { busy, run } = useAction();
  useEffect(() => {
    const timer = setInterval(list.reload, 60_000);
    return () => clearInterval(timer);
  }, [list.reload]);
  if (list.error) return <LoadError message={list.error} />;
  const set = (id: string, body: Record<string, unknown>, done: string) =>
    void run(async () => {
      await crmSend(crm.api(`/lobby/${id}`), body);
      list.reload();
    }, done);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {crm.can("lobby_manage") && (
          <Button className="rounded-full" onClick={() => setAdding(true)}>
            <UserPlus className="h-4 w-4" />
            <T>{"Check a visitor in"}</T>
          </Button>
        )}
        <Button variant="outline" className="rounded-full" onClick={() => setQr(true)}>
          <QrCode className="h-4 w-4" />
          <T>{"Office QR code"}</T>
        </Button>
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <EmptyState title={t("No visitors today")} />
      ) : (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
          {list.data.map((v) => (
            <li key={v.id} className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium">{v.name}</p>
                <p className="text-xs text-muted-foreground">
                  {[v.phone, v.purpose, dayTime(v.checkedInAt), v.via === "qr" ? t("QR code") : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {v.leadId && (
                  <Link
                    className="text-xs text-primary hover:underline"
                    href={crm.href(`/leads/${v.leadId}`)}
                  >
                    {t("Open lead")}
                  </Link>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Pill status={v.status} label={LOBBY_LABELS[v.status]} />
                <Choice
                  className="w-40"
                  value={v.hostUserId}
                  placeholder="Who sees them"
                  ariaLabel="Host"
                  onChange={(hostUserId) => set(v.id, { hostUserId }, "Staff member told")}
                  options={hosts}
                />
                {v.status === "waiting" && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => set(v.id, { status: "with_staff" }, "Saved")}
                  >
                    <T>{"With staff"}</T>
                  </Button>
                )}
                {v.status !== "served" && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => set(v.id, { status: "served" }, "Saved")}
                  >
                    <T>{"Served"}</T>
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <CheckInDialog
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            list.reload();
          }}
        />
      )}
      {qr && <QrDialog onClose={() => setQr(false)} />}
    </div>
  );
}

function CheckInDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const crm = useCrm();
  const hosts = useHosts();
  const { busy, run } = useAction();
  const [f, setF] = useState({ name: "", phone: "", purpose: "", host: "none", project: "none" });
  return (
    <FormDialog
      open
      title="Check a visitor in"
      description="With a phone and a project, the visitor also becomes a lead."
      onClose={onClose}
      busy={busy}
      onSubmit={() =>
        void run(async () => {
          await crmSend(crm.api("/lobby"), {
            name: f.name,
            phone: f.phone || undefined,
            purpose: f.purpose || undefined,
            hostUserId: f.host === "none" ? undefined : f.host,
            developmentId: f.project === "none" ? undefined : f.project,
          });
          onSaved();
        }, "Checked in")
      }
    >
      <Field label="Name">
        <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </Field>
      <Field label="Mobile number (optional)">
        <Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
      </Field>
      <Field label="Here for">
        <Input value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} />
      </Field>
      <Field label="Project (optional)">
        <Choice
          value={f.project}
          onChange={(v) => setF({ ...f, project: v })}
          options={[["none", "None"], ...crm.me.projects.map((p) => [p.id, p.name] as const)]}
        />
      </Field>
      <Field label="Who sees them">
        <Choice
          value={f.host}
          onChange={(v) => setF({ ...f, host: v })}
          options={[["none", "Not yet"], ...hosts]}
        />
      </Field>
    </FormDialog>
  );
}

function QrDialog({ onClose }: { onClose: () => void }) {
  const crm = useCrm();
  const t = useT();
  const code = useCrmData<{ path: string }>(crm.api("/office"));
  const [image, setImage] = useState("");
  const [path, setPath] = useState("");
  const { busy, run } = useAction();
  const link = path || code.data?.path || "";
  useEffect(() => {
    if (!link) return;
    let alive = true;
    void import("qrcode").then((QR) =>
      QR.toDataURL(`${window.location.origin}${link}`, { width: 320, margin: 1 }).then((url) => {
        if (alive) setImage(url);
      }),
    );
    return () => {
      alive = false;
    };
  }, [link]);
  return (
    <FormDialog
      open
      title="Office QR code"
      description="Print it for reception: visitors scan it and check themselves in."
      onClose={onClose}
      onSubmit={onClose}
      submitLabel="Close"
    >
      {code.error ? (
        <LoadError message={code.error} />
      ) : !image ? (
        <Loading />
      ) : (
        <div className="space-y-3 text-center">
          <img src={image} alt={t("Office QR code")} className="mx-auto h-64 w-64" />
          <p className="break-all text-xs text-muted-foreground">{`${typeof window === "undefined" ? "" : window.location.origin}${link}`}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const w = window.open("", "_blank", "width=480,height=640");
                if (!w) return;
                w.document.write(
                  `<img src="${image}" style="width:320px;height:320px;display:block;margin:40px auto" alt=""><p style="text-align:center;font-family:sans-serif">${t("Scan to check in")}</p>`,
                );
                w.document.close();
                w.print();
              }}
            >
              <Printer className="h-4 w-4" />
              <T>{"Print"}</T>
            </Button>
            {crm.isDeveloper && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const next = await crmSend<{ path: string }>(crm.api("/office"), {});
                    setImage("");
                    setPath(next.path);
                  }, "New code made; the old one no longer works")
                }
              >
                <T>{"Make a new code"}</T>
              </Button>
            )}
          </div>
        </div>
      )}
    </FormDialog>
  );
}
