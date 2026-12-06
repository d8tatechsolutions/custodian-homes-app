"use client";

import { CheckCircle2, ClipboardList, Clock, Loader2, Plus, Wrench } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { LoadError } from "@/components/common/LoadError";
import { DashboardShell } from "@/components/DashboardShell";
import { T } from "@/components/i18n/T";
import { SearchInput } from "@/components/SearchInput";
import { StatCard } from "@/components/StatCard";
import { LegacyTaskBoard, type TaskView, TaskViewToggle } from "@/components/tasks/LegacyTaskBoard";
import { TasksPageSwitch } from "@/components/tasks/TasksPageSwitch";
import { Badge } from "@/components/ui/badge";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { adminNav as nav } from "@/config/dashboardNav";
import type { TaskPriority, TaskStatus } from "@/data/dashboard";
import { useCaretakers } from "@/hooks/use-caretakers";
import { useProperties } from "@/hooks/use-properties";
import { useTaskMutations, useTasks } from "@/hooks/use-tasks";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { TASK_STATUS_LABELS } from "@/lib/maintenance/enums";
import { isUserFacingError } from "@/lib/public-error";
import { matchesQuery } from "@/lib/search";

const statusClass: Record<TaskStatus, string> = {
  open: "bg-warning/15 text-warning",
  "in-progress": "bg-primary/15 text-primary",
  done: "bg-success/15 text-success",
};

const priorityClass: Record<TaskPriority, string> = {
  low: "bg-muted text-muted-foreground",
  medium: "bg-warning/15 text-warning",
  high: "bg-destructive/15 text-destructive",
};

type Filter = "open" | "in-progress" | "done";

const AdminTasksPage = () => {
  const t = useT();
  const { properties } = useProperties();
  const { caretakers } = useCaretakers();
  const { items, loading, error, refetch } = useTasks();
  const { createTask, updateTask, pending } = useTaskMutations();

  const [filter, setFilter] = useState<Filter>("open");
  const [view, setView] = useState<TaskView>("list");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [property, setProperty] = useState("");
  const [assignee, setAssignee] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");

  // assignedTo stores a user id; names come from the loaded staff list, with
  // the stored name (or legacy raw value) as fallback so old rows still render.
  const assigneeNames = useMemo(() => new Map(caretakers.map((c) => [c.id, c.name])), [caretakers]);
  const resolveAssignee = (task: { assignedTo?: string; assignedToName?: string }) =>
    assigneeNames.get(task.assignedTo ?? "") || task.assignedToName || task.assignedTo || "";

  const openCount = items.filter((t) => t.status === "open").length;
  const inProgressCount = items.filter((t) => t.status === "in-progress").length;
  const doneCount = items.filter((t) => t.status === "done").length;
  const matching = items.filter((t) =>
    matchesQuery(query, t.title, t.property, resolveAssignee(t), t.notes, t.priority, t.status),
  );
  const visible = matching.filter((t) => t.status === filter);

  const submit = async () => {
    if (!title.trim()) {
      toast.error(t("Task title is required"));
      return;
    }
    const assigned = caretakers.find((c) => c.id === assignee);
    try {
      await createTask({
        title: title.trim(),
        propertyId: property || undefined,
        priority,
        status: "open",
        assignedTo: assignee || undefined,
        assignedToName: assigned?.name ?? "",
        dueDate: dueDate ? `${dueDate}T23:59:59` : new Date().toISOString(),
        notes: notes.trim() || undefined,
      });
      toast.success(t("Task created"), {
        description: assigned
          ? t("Assigned to {name}.", { name: assigned.name })
          : t("Task added."),
      });
      setTitle("");
      setProperty("");
      setAssignee("");
      setDueDate("");
      setNotes("");
      setOpen(false);
      refetch();
    } catch (err) {
      toast.error(isUserFacingError(err) ? err.message : t("Failed to create task"));
    }
  };

  const moveTo = async (task: { _id: string }, next: TaskStatus) => {
    try {
      await updateTask(task._id, { status: next });
      toast.success(t("Task moved to {status}", { status: t(TASK_STATUS_LABELS[next]) }));
      refetch();
    } catch (err) {
      toast.error(isUserFacingError(err) ? err.message : t("Failed to update task"));
    }
  };

  const advance = (task: { _id: string; status: TaskStatus }) =>
    moveTo(
      task,
      task.status === "open" ? "in-progress" : task.status === "in-progress" ? "done" : "open",
    );

  return (
    <DashboardShell
      roleName="Owner"
      nav={nav}
      title={t("Tasks & Maintenance")}
      subtitle="Assign repairs, follow up with caretakers, and resolve issues fast."
    >
      <div className="mb-6 flex justify-end">
        <Button className="rounded-full" onClick={() => setOpen(true)}>
          <Plus className="mr-2 h-4 w-4" />
          <T>{"Assign task"}</T>
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-3 md:[&>*:last-child:nth-child(odd)]:col-span-1">
        <StatCard label="Open tasks" value={openCount} icon={ClipboardList} />
        <StatCard label="In progress" value={inProgressCount} icon={Clock} />
        <StatCard label="Resolved" value={doneCount} icon={CheckCircle2} />
      </div>

      <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <TaskViewToggle view={view} onChange={setView} />
          {view === "list" && (
            <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
              <TabsList>
                <TabsTrigger value="open">
                  <T>{"Open ("}</T>
                  {openCount})
                </TabsTrigger>
                <TabsTrigger value="in-progress">
                  <T>{"In progress ("}</T>
                  {inProgressCount})
                </TabsTrigger>
                <TabsTrigger value="done">
                  <T>{"Resolved ("}</T>
                  {doneCount})
                </TabsTrigger>
              </TabsList>
            </Tabs>
          )}
        </div>
        <div className="w-full sm:w-72">
          <SearchInput
            placeholder={t("Search by title, property, assignee…")}
            value={query}
            onChange={setQuery}
          />
        </div>
      </div>

      {loading && (
        <div className="mt-6 flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> <T>{"Loading tasks…"}</T>
        </div>
      )}
      <LoadError message={error} className="mt-6" />

      {view === "board" ? (
        <div className="mt-6">
          {!loading && (
            <LegacyTaskBoard
              tasks={matching}
              resolveAssignee={resolveAssignee}
              disabled={pending}
              onMove={(task, to) => moveTo(task, to)}
            />
          )}
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {!loading && visible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border p-12 text-center text-muted-foreground">
              <T>{"No"}</T> <T>{filter}</T> <T>{"tasks match your query."}</T>
            </div>
          ) : (
            visible.map((t) => (
              <div
                key={t._id}
                className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft transition-all hover:border-primary/40 md:flex-row md:items-center md:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h4 className="font-medium text-foreground">{t.title}</h4>
                    <Badge variant="outline" className={priorityClass[t.priority as TaskPriority]}>
                      <T>{t.priority ?? ""}</T>
                    </Badge>
                    <Badge variant="outline" className={statusClass[t.status as TaskStatus]}>
                      <T>{t.status === "in-progress" ? "In progress" : t.status}</T>
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t.property || "—"} <T>{"· Assigned to"}</T> {resolveAssignee(t) || "—"}{" "}
                    <T>{"· Due"}</T> {formatDate(t.dueDate)}
                  </p>
                  {t.notes && <p className="text-xs text-muted-foreground/80 italic">{t.notes}</p>}
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    disabled={pending}
                    onClick={() => advance({ _id: t._id, status: t.status as TaskStatus })}
                  >
                    <Wrench className="mr-1.5 h-3.5 w-3.5" />
                    <T>
                      {t.status === "open"
                        ? "Start task"
                        : t.status === "in-progress"
                          ? "Mark done"
                          : "Reopen"}
                    </T>
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>
              <T>{"Assign a maintenance task"}</T>
            </DialogTitle>
            <DialogDescription>
              <T>{"Assign repairs, inspections, or turns to your on-site caretakers."}</T>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                <T>{"Title"}</T>
              </div>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("e.g. Fix leaking pipe in Unit 4B")}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="text-sm font-medium text-muted-foreground">
                  <T>{"Property"}</T>
                </div>
                <Select value={property} onValueChange={setProperty}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("All properties")} />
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
              <div className="space-y-1.5">
                <div className="text-sm font-medium text-muted-foreground">
                  <T>{"Assign to"}</T>
                </div>
                <Select value={assignee} onValueChange={setAssignee}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("Caretaker")} />
                  </SelectTrigger>
                  <SelectContent>
                    {caretakers.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="text-sm font-medium text-muted-foreground">
                  <T>{"Priority"}</T>
                </div>
                <Select value={priority} onValueChange={(v) => setPriority(v as TaskPriority)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">
                      <T>{"Low"}</T>
                    </SelectItem>
                    <SelectItem value="medium">
                      <T>{"Medium"}</T>
                    </SelectItem>
                    <SelectItem value="high">
                      <T>{"High"}</T>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <div className="text-sm font-medium text-muted-foreground">
                  <T>{"Due date"}</T>
                </div>
                <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                <T>{"Notes"}</T>
              </div>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                placeholder={t("Service provider details or instructions…")}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setOpen(false)}>
              <T>{"Cancel"}</T>
            </Button>
            <Button className="rounded-full" disabled={pending} onClick={submit}>
              {pending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Plus className="mr-2 h-4 w-4" />
              )}
              <T>{"Assign task"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardShell>
  );
};

/** New hub when TASKS_V2_ENABLED is on; the page above is unchanged otherwise. */
const TasksPage = () => (
  <TasksPageSwitch
    viewerRole="admin"
    roleName="Owner"
    nav={nav}
    basePath="/dashboard/admin/tasks"
    invoicesHref="/dashboard/admin/accounting"
    Legacy={AdminTasksPage}
  />
);

export default TasksPage;
