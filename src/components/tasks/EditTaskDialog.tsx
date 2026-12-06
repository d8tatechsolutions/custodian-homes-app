"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import {
  isLocationComplete,
  LocationPicker,
  type LocationValue,
} from "@/components/tasks/LocationPicker";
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
import { taskActions, useTaskCategories } from "@/hooks/use-maintenance";
import { useProperties } from "@/hooks/use-properties";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import type { MaintenanceTask, TaskPriority } from "@/types/maintenance";

interface EditTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: MaintenanceTask;
  onSaved: (task: MaintenanceTask) => void;
}

/** Edits a task's details. Status and assignment have their own actions. */
export function EditTaskDialog({ open, onOpenChange, task, onSaved }: EditTaskDialogProps) {
  const t = useT();
  const { properties } = useProperties();
  const { categories } = useTaskCategories();
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? "");
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [category, setCategory] = useState(task.category ?? "");
  const [dueDate, setDueDate] = useState(task.dueDate?.slice(0, 10) ?? "");
  const [scheduledFor, setScheduledFor] = useState(task.scheduledFor ?? "");
  const [location, setLocation] = useState<LocationValue>({ kind: "property" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(task.title);
    setNotes(task.notes ?? "");
    setPriority(task.priority);
    setCategory(task.category ?? "");
    setDueDate(task.dueDate?.slice(0, 10) ?? "");
    setScheduledFor(task.scheduledFor ?? "");
    setLocation(
      task.location
        ? {
            kind: task.location.kind,
            blockId: task.location.blockId || undefined,
            floorId: task.location.floorId || undefined,
            unitId: task.location.unitId || undefined,
            commonAreaId: task.location.commonAreaId || undefined,
          }
        : { kind: "property" },
    );
  }, [open, task]);

  const blocks = properties.find((p) => p._id === task.propertyId)?.blocks ?? [];
  const invalid = !title.trim() || !dueDate || !isLocationComplete(location);

  const save = async () => {
    setSaving(true);
    try {
      const updated = await taskActions.update(task._id, {
        title: title.trim(),
        notes: notes.trim(),
        priority,
        category,
        dueDate,
        scheduledFor,
        location,
      });
      toast.success(t("Task updated"));
      onSaved(updated);
      onOpenChange(false);
    } catch (error) {
      toast.error(isUserFacingError(error) ? error.message : t("Could not save the task"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <T>{"Edit task"}</T>
          </DialogTitle>
          <DialogDescription>
            <T>{"Status and assignment are changed from the task page."}</T>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="edit-title">
              <T>{"Title"}</T>
            </Label>
            <Input
              id="edit-title"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>
                <T>{"Category"}</T>
              </Label>
              <Select
                value={category || "__none__"}
                onValueChange={(v) => setCategory(v === "__none__" ? "" : v)}
              >
                <SelectTrigger aria-label={t("Category")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">
                    <T>{"No category"}</T>
                  </SelectItem>
                  {category && !categories.some((c) => c.name === category) ? (
                    <SelectItem value={category}>{category}</SelectItem>
                  ) : null}
                  {categories.map((c) => (
                    <SelectItem key={`${c.builtIn}-${c.name}`} value={c.name}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>
                <T>{"Priority"}</T>
              </Label>
              <Select value={priority} onValueChange={(v) => setPriority(v as TaskPriority)}>
                <SelectTrigger aria-label={t("Priority")}>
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
          <LocationPicker
            propertyId={task.propertyId}
            blocks={blocks}
            value={location}
            onChange={setLocation}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-due">
                <T>{"Due date"}</T>
              </Label>
              <Input
                id="edit-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-scheduled">
                <T>{"Scheduled for"}</T>
              </Label>
              <Input
                id="edit-scheduled"
                type="date"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-notes">
              <T>{"Details"}</T>
            </Label>
            <Textarea
              id="edit-notes"
              rows={3}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            className="rounded-full"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            <T>{"Cancel"}</T>
          </Button>
          <Button className="rounded-full" disabled={saving || invalid} onClick={() => void save()}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            <T>{"Save"}</T>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
