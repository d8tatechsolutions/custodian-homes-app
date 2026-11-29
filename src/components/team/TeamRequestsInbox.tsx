"use client";

import { Check, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useReceivedTeamRequests } from "@/hooks/use-team-requests";

const ROLE_WORD = { caretaker: "caretaker", custodian: "custodian" } as const;

/**
 * Team requests sent to a caretaker, agent or custodian, with Accept / Decline.
 * Shown at the top of their dashboard home; hidden when there are none.
 */
export const TeamRequestsInbox = () => {
  const { requests, loading, answer, pendingId } = useReceivedTeamRequests();

  if (loading || requests.length === 0) return null;

  const respond = async (id: string, action: "accept" | "decline", ownerName: string) => {
    try {
      await answer(id, action);
      if (action === "accept") {
        toast.success(`You joined ${ownerName}'s team`);
        // What you can see now depends on the team: reload the dashboard.
        window.location.reload();
      } else {
        toast.success("Request declined");
      }
    } catch (err) {
      toast.error("Could not answer the request", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <section
      id="team-requests"
      className="mb-6 scroll-mt-24 rounded-2xl border border-primary/30 bg-primary/5 p-5"
      aria-label="Team requests"
    >
      <div className="mb-3 flex items-center gap-2">
        <UserPlus className="h-4 w-4 text-primary" />
        <h2 className="font-display text-lg">Team requests</h2>
      </div>
      <ul className="space-y-3">
        {requests.map((request) => (
          <li
            key={request.id}
            className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-sm">
              <span className="font-medium">{request.ownerName}</span> invited you to join their
              team as a {ROLE_WORD[request.role]}.
            </p>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
              <Button
                variant="outline"
                className="rounded-full"
                disabled={pendingId === request.id}
                onClick={() => void respond(request.id, "decline", request.ownerName)}
              >
                <X className="mr-1 h-4 w-4" />
                Decline
              </Button>
              <Button
                className="rounded-full"
                disabled={pendingId === request.id}
                onClick={() => void respond(request.id, "accept", request.ownerName)}
              >
                <Check className="mr-1 h-4 w-4" />
                Accept
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};
