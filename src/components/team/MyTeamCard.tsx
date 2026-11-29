"use client";

import { LogOut, Users } from "lucide-react";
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
import { useMyTeam } from "@/hooks/use-team";

/** Settings card for caretakers, agents and custodians: whose team they're on, and Leave team. */
export function MyTeamCard() {
  const { team, loading, leave, leaving } = useMyTeam();

  const onLeave = async () => {
    try {
      await leave();
      toast.success("You left the team");
      // What you can see depends on the team: reload the dashboard.
      window.location.reload();
    } catch (error) {
      toast.error("Could not leave the team", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-6 shadow-soft">
      <div className="mb-2 flex items-center gap-2">
        <Users className="h-4 w-4 text-primary" />
        <h2 className="font-display text-lg">Your team</h2>
      </div>
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : team ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            You&apos;re on <span className="font-medium text-foreground">{team.ownerName}</span>
            &apos;s team.
          </p>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="rounded-full" disabled={leaving}>
                <LogOut className="mr-1 h-4 w-4" />
                Leave team
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Leave {team.ownerName}&apos;s team?</AlertDialogTitle>
                <AlertDialogDescription>
                  You lose access to all their properties at once, and your open tasks go back to
                  their team. Your account stays active, so you can join another team later.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Stay</AlertDialogCancel>
                <AlertDialogAction onClick={() => void onLeave()}>Leave team</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          You&apos;re not on a team yet. When an owner sends you a team request, it appears on your
          dashboard.
        </p>
      )}
    </section>
  );
}
