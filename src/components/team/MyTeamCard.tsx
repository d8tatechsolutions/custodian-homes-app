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
import { type MyTeamPlace, useMyTeam } from "@/hooks/use-team";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

/**
 * Settings card for caretakers, agents and custodians: whose team they're on,
 * and Leave team. An agent on several owners' teams (decision 2026-12-10) sees
 * each team with its own Leave button; leaving one keeps the others.
 */
export function MyTeamCard() {
  const t = useT();
  const { team, loading, leave, leaving } = useMyTeam();
  const teams: MyTeamPlace[] = team?.teams?.length
    ? team.teams
    : team
      ? [{ id: "", name: team.ownerName, propertyIds: [] }]
      : [];
  const several = teams.length > 1;

  const onLeave = async (place: MyTeamPlace) => {
    try {
      await leave(several ? place.id : undefined);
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
          <T>{several ? "Your teams" : "Your team"}</T>
        </h2>
      </div>
      {loading ? (
        <p className="text-sm text-muted-foreground">
          <T>{"Loading…"}</T>
        </p>
      ) : teams.length > 0 ? (
        <>
          {several && (
            <p className="mb-3 text-sm text-muted-foreground">
              <T>
                {
                  "You work for several owners. Each owner decides what you may do on their properties."
                }
              </T>
            </p>
          )}
          <ul className="divide-y divide-border">
            {teams.map((place) => (
              <li
                key={place.id || place.name}
                className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <p className="min-w-0 break-words text-sm text-muted-foreground">
                  {t("You're on {name}'s team.", { name: place.name })}
                </p>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="outline"
                      className="shrink-0 self-start rounded-full sm:self-auto"
                      disabled={leaving}
                    >
                      <LogOut className="h-4 w-4" />
                      <T>{"Leave team"}</T>
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {t("Leave {name}'s team?", { name: place.name })}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        <T>
                          {several
                            ? "You lose access to their properties at once, and your open tasks there go back to their team. Your other teams stay as they are."
                            : "You lose access to all their properties at once, and your open tasks go back to their team. Your account stays active, so you can join another team later."}
                        </T>
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>
                        <T>{"Stay"}</T>
                      </AlertDialogCancel>
                      <AlertDialogAction onClick={() => void onLeave(place)}>
                        <T>{"Leave team"}</T>
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </li>
            ))}
          </ul>
        </>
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
