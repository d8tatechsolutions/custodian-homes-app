"use client";

import { UserMinus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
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
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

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
  const t = useT();
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      await removeTeamMember(userId);
      toast.success(t("{name} was removed from your team", { name }));
      onRemoved?.();
    } catch (error) {
      toast.error(t("Could not remove the team member"), {
        description: isUserFacingError(error) ? error.message : undefined,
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
          <T>{"Remove from team"}</T>
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            <T>{"Remove"}</T> {name} <T>{"from your team?"}</T>
          </AlertDialogTitle>
          <AlertDialogDescription>
            <T>
              {
                "They lose access to all your properties at once. Their open tasks go back to the property's team, or to you if nobody else covers it. Their account stays active, and you can send them a new team request later."
              }
            </T>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>
            <T>{"Cancel"}</T>
          </AlertDialogCancel>
          <AlertDialogAction onClick={() => void remove()}>
            <T>{"Remove from team"}</T>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
