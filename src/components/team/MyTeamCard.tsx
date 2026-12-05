"use client";

import { LogOut, Users } from "lucide-react";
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
import { useMyTeam } from "@/hooks/use-team";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

/** Settings card for caretakers, agents and custodians: whose team they're on, and Leave team. */
export function MyTeamCard() {
  const t = useT();
  const { team, loading, leave, leaving } = useMyTeam();

  const onLeave = async () => {
    try {
      await leave();
      toast.success(t("You left the team"));
      // What you can see depends on the team: reload the dashboard.
      window.location.reload();
    } catch (error) {
      toast.error(t("Could not leave the team"), {
        description: isUserFacingError(error) ? error.message : undefined,
      });
    }
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-6 shadow-soft">
      <div className="mb-2 flex items-center gap-2">
        <Users className="h-4 w-4 text-primary" />
        <h2 className="font-display text-lg">
          <T>{"Your team"}</T>
        </h2>
      </div>
      {loading ? (
        <p className="text-sm text-muted-foreground">
          <T>{"Loading…"}</T>
        </p>
      ) : team ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            <T>{"You're on"}</T>{" "}
            <span className="font-medium text-foreground">{team.ownerName}</span>
            <T>{"'s team."}</T>
          </p>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="rounded-full" disabled={leaving}>
                <LogOut className="mr-1 h-4 w-4" />
                <T>{"Leave team"}</T>
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  <T>{"Leave"}</T> {team.ownerName}
                  <T>{"'s team?"}</T>
                </AlertDialogTitle>
                <AlertDialogDescription>
                  <T>
                    {
                      "You lose access to all their properties at once, and your open tasks go back to their team. Your account stays active, so you can join another team later."
                    }
                  </T>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>
                  <T>{"Stay"}</T>
                </AlertDialogCancel>
                <AlertDialogAction onClick={() => void onLeave()}>
                  <T>{"Leave team"}</T>
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          <T>
            {
              "You're not on a team yet. When an owner sends you a team request, it appears on your dashboard."
            }
          </T>
        </p>
      )}
    </section>
  );
}
