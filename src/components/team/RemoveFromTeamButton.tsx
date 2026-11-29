"use client";

import { UserMinus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { removeTeamMember } from "@/hooks/use-team";

/**
 * "Remove from team" with a confirmation. Ends the person's access to the
 * owner's properties and moves their open tasks back; their account stays.
 */
export function RemoveFromTeamButton({
  userId,
  name,
  onRemoved,
}: {
  userId: string;
  name: string;
  onRemoved?: () => void;
}) {
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      await removeTeamMember(userId);
      toast.success(`${name} was removed from your team`);
      onRemoved?.();
    } catch (error) {
      toast.error("Could not remove the team member", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm" className="rounded-full" disabled={busy}>
          <UserMinus className="mr-1 h-3.5 w-3.5" />
          Remove from team
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name} from your team?</AlertDialogTitle>
          <AlertDialogDescription>
            They lose access to all your properties at once. Their open tasks go back to the
            property&apos;s team, or to you if nobody else covers it. Their account stays active,
            and you can send them a new team request later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => void remove()}>Remove from team</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
