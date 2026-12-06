"use client";

import { CheckCircle2, ClipboardList, Clock, Loader2, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { LoadError } from "@/components/common/LoadError";
import { hasCaretakerPrivilege, NoAccessPage } from "@/components/common/NoAccessPage";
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
import type { TaskPriority, TaskStatus } from "@/data/dashboard";
import { useAuth } from "@/hooks/use-auth";
import { useCaretakerNav } from "@/hooks/use-caretaker-nav";
import { useProperties } from "@/hooks/use-properties";
import { useTaskMutations, useTasks } from "@/hooks/use-tasks";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { TASK_STATUS_LABELS } from "@/lib/maintenance/enums";
import { isAccessNotice } from "@/lib/not-assigned";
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

const CaretakerTasksPage = () => {
  const t = useT();
  const nav = useCaretakerNav();
  const { user } = useAuth();
  const caretakerName = user?.name ?? "Caretaker";

  const { properties } = useProperties();
  const { items, loading, error, refetch } = useTasks();
  const { createTask, updateTask, pending } = useTaskMutations();

  const [filter, setFilter] = useState<Filter>("open");
  const [view, setView] = useState<TaskView>("list");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [property, setProperty] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");

  // assignedTo stores a user id; the signed-in caretaker is the loaded user
  // here, and other assignees resolve via the stored name (or legacy raw value).
  const assigneeNames = useMemo(() => {
    const names = new Map<string, string>();
    if (user?.id) names.set(user.id, caretakerName);
    return names;
  }, [user?.id, caretakerName]);
  const resolveAssignee = (task: { assignedTo?: string; assignedToName?: string }) =>
    assigneeNames.get(task.assignedTo ?? "") || task.assignedToName || task.assignedTo || "";

  const openCount = items.filter((t) => t.status === "open").length;
  const inProgressCount = items.filter((t) => t.status === "in-progress").length;
  const doneCount = items.filter((t) => t.status === "done").length;
  const matching = items.filter((t) =>
    matchesQuery(query, t.title, t.property, resolveAssignee(t), t.notes, t.priority),
  );
  const visible = matching.filter((t) => t.status === filter);

  const submit = async () => {
    if (!title.trim()) {
      toast.error(t("Task title is required"));
      return;
    }
    try {
      await createTask({
        title: title.trim(),
        propertyId: property || undefined,
        priority,
        status: "open",
        assignedTo: user?.id ?? "",
        assignedToName: caretakerName,
        dueDate: dueDate ? `${dueDate}T23:59:59` : new Date().toISOString(),
        notes: notes.trim() || undefined,
      });
      toast.success(t("Task created"), {
        description: t("{title} has been assigned to you.", { title: title.trim() }),
      });
      setTitle("");
      setNotes("");
      setOpen(false);
      refetch();
    } catch (err) {
      toast.error(isUserFacingError(err) ? err.message : t("Failed to create task"));
    }
  };

  const setStatus = async (id: string, status: TaskStatus) => {
    try {
      await updateTask(id, {
        status,
        completedAt: status === "done" ? new Date().toISOString() : "",
      });
      toast.success(
        status === "done"
          ? t("Task completed")
          : t("Task moved to {status}", { status: t(TASK_STATUS_LABELS[status]) }),
      );
      refetch();
    } catch (err) {
      toast.error(isUserFacingError(err) ? err.message : t("Failed to update task"));
    }
  };

  const counts: Record<Filter, number> = {
    open: openCount,
    "in-progress": inProgressCount,
    done: doneCount,
  };

  return (
    <DashboardShell
      roleName="Caretaker"
      nav={nav}
      title={t("Tasks & Maintenance")}
      subtitle="Keep maintenance work moving across your properties."
    >
      {!isAccessNotice(error) && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 md:grid-cols-3 md:[&>*:last-child:nth-child(odd)]:col-span-1">
            <StatCard label="Open" value={openCount} icon={ClipboardList} />
            <StatCard label="In progress" value={inProgressCount} icon={Clock} />
            <StatCard label="Completed" value={doneCount} icon={CheckCircle2} />
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <TaskViewToggle view={view} onChange={setView} />
              {view === "list" && (
                <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
                  <TabsList>
                    {(["open", "in-progress", "done"] as const).map((f) => (
                      <TabsTrigger key={f} value={f}>
                        <T>{f === "open" ? "Open" : f === "done" ? "Completed" : "In progress"}</T>
                        <span className="ml-1.5 text-xs text-muted-foreground">{counts[f]}</span>
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder={t("Search tasks…")}
                className="w-full sm:w-56"
              />
              <Button className="rounded-full" onClick={() => setOpen(true)}>
                <Plus className="h-4 w-4" />
                <T>{"New task"}</T>
              </Button>
            </div>
          </div>
        </>
      )}

      {loading && (
        <div className="mt-6 flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> <T>{"Loading tasks…"}</T>
        </div>
      )}
      <LoadError message={error} className={isAccessNotice(error) ? undefined : "mt-6"} />

      {isAccessNotice(error) ? null : view === "board" ? (
        <div className="mt-6">
          {!loading && (
            <LegacyTaskBoard
              tasks={matching}
              resolveAssignee={resolveAssignee}
              disabled={pending}
              onMove={(t, to) => setStatus(t._id, to)}
            />
          )}
        </div>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {!loading && !error && visible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/50 p-10 text-center md:col-span-3">
              <ClipboardList className="mx-auto h-8 w-8 text-muted-foreground" />
              <h3 className="mt-3 font-display text-xl">
                <T>{filter === "done" ? "No completed tasks yet" : "Nothing in this view"}</T>
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                <T>
                  {items.some((t) => t.status === filter)
                    ? "No tasks match your search."
                    : filter === "done"
                      ? "Tasks you finish will land here."
                      : "Create a task to keep maintenance on track."}
                </T>
              </p>
            </div>
          ) : (
            visible.map((task) => (
              <div
                key={task._id}
                className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-soft"
              >
                <div className="flex items-start justify-between gap-3">
                  <Badge
                    className={`${priorityClass[task.priority as TaskPriority]} capitalize hover:opacity-100`}
                  >
                    <T>{task.priority ?? ""}</T> <T>{"priority"}</T>
                  </Badge>
                  <Badge
                    className={`${statusClass[task.status as TaskStatus]} capitalize hover:opacity-100`}
                  >
                    <T>{task.status === "in-progress" ? "In progress" : task.status}</T>
                  </Badge>
                </div>
                <h3 className="mt-3 font-display text-lg font-semibold leading-snug">
                  {task.title}
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">{task.property || "—"}</p>
                {task.notes && <p className="mt-3 text-sm text-muted-foreground">{task.notes}</p>}
                <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                  <span>
                    <T>{"Due"}</T> {formatDate(task.dueDate)}
                    {task.completedAt ? ` · done ${formatDate(task.completedAt)}` : ""}
                  </span>
                  <span className="font-medium text-foreground">
                    {resolveAssignee(task) || "—"}
                  </span>
                </div>
                <div className="mt-4 flex gap-2">
                  {task.status !== "done" && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 rounded-full"
                      disabled={pending}
                      onClick={() =>
                        setStatus(task._id, task.status === "open" ? "in-progress" : "open")
                      }
                    >
                      <T>{task.status === "open" ? "Start work" : "Reopen"}</T>
                    </Button>
                  )}
                  {task.status !== "done" ? (
                    <Button
                      size="sm"
                      className="flex-1 rounded-full"
                      disabled={pending}
                      onClick={() => setStatus(task._id, "done")}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <T>{"Mark done"}</T>
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 rounded-full"
                      disabled={pending}
                      onClick={() => setStatus(task._id, "open")}
                    >
                      <T>{"Reopen"}</T>
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>{"New maintenance task"}</T>
            </DialogTitle>
            <DialogDescription>
              <T>{"Assign work to yourself or a vendor for one of your properties."}</T>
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
                placeholder={t("e.g. Repair lobby gate")}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="text-sm font-medium text-muted-foreground">
                  <T>{"Property"}</T>
                </div>
                <Select value={property} onValueChange={setProperty}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("Select property")} />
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
            </div>
            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                <T>{"Due date"}</T>
              </div>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                <T>{"Notes"}</T>
              </div>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                placeholder={t("Any instructions or service provider details…")}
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
              <T>{"Create task"}</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardShell>
  );
};

/** New hub when TASKS_V2_ENABLED is on; the page above is unchanged otherwise. */
const TasksPage = () => {
  const t = useT();
  const nav = useCaretakerNav();
  const { user } = useAuth();
  // Tasks need "Manage tasks" (decision 2026-11-30: no exception for own tasks).
  if (user && !hasCaretakerPrivilege(user, "manage_tasks")) {
    return (
      <NoAccessPage
        nav={nav}
        roleName="Caretaker"
        title={t("Tasks & Maintenance")}
        subtitle="Keep maintenance work moving across your properties."
      />
    );
  }
  return (
    <TasksPageSwitch
      viewerRole="caretaker"
      roleName="Caretaker"
      nav={nav}
      basePath="/dashboard/caretaker/tasks"
      Legacy={CaretakerTasksPage}
    />
  );
};

export default TasksPage;
