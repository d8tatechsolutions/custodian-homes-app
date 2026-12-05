"use client";

import { Clock, X } from "lucide-react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { useSentTeamRequests } from "@/hooks/use-team-requests";
import { relativeTime } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

const ROLE_WORD = { caretaker: "Caretaker", custodian: "Custodian" } as const;

/**
 * Team requests the owner's side sent that are still waiting. Shown on the Team
 * page; hidden when there are none.
 */
export const PendingTeamRequests = () => {
  const t = useT();
  const { requests, loading, error, cancel, pendingId } = useSentTeamRequests();

  if (loading || error || requests.length === 0) return null;

  const onCancel = async (id: string, who: string) => {
    try {
      await cancel(id);
      toast.success(t("Request cancelled"), { description: who });
    } catch (err) {
      toast.error(t("Could not cancel the request"), {
        description: isUserFacingError(err) ? err.message : undefined,
      });
    }
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-soft">
      <div className="mb-3 flex items-center gap-2">
        <Clock className="h-4 w-4 text-primary" />
        <h3 className="font-display text-lg">
          <T>{"Waiting for an answer"}</T>
        </h3>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        <T>{"These people have a team request from you. They join your team once they accept."}</T>
      </p>
      <ul className="divide-y divide-border">
        {requests.map((request) => {
          const who = request.name || request.email || request.phone || "Team member";
          return (
            <li key={request.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{who}</p>
                <p className="truncate text-xs text-muted-foreground">
                  <T>{ROLE_WORD[request.role]}</T>
                  {request.email && request.email !== who ? ` · ${request.email}` : ""}
                  {request.createdAt
                    ? ` · sent ${relativeTime(request.createdAt).toLowerCase()}`
                    : ""}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 rounded-full"
                disabled={pendingId === request.id}
                onClick={() => void onCancel(request.id, who)}
              >
                <X className="mr-1 h-3.5 w-3.5" />
                <T>{"Cancel"}</T>
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
