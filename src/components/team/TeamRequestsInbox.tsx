"use client";

import { Check, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import { Button } from "@/components/ui/button";
import { useReceivedTeamRequests } from "@/hooks/use-team-requests";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";
import { roleRoute } from "@/lib/role-routes";

const ROLE_WORD = { caretaker: "caretaker", custodian: "custodian" } as const;

/**
 * Team requests sent to a caretaker, agent or custodian, with Accept / Decline.
 * Shown at the top of their dashboard home; hidden when there are none.
 */
export const TeamRequestsInbox = () => {
  const t = useT();
  const { requests, loading, answer, pendingId } = useReceivedTeamRequests();

  if (loading || requests.length === 0) return null;

  const respond = async (
    id: string,
    action: "accept" | "decline",
    ownerName: string,
    role: "caretaker" | "custodian",
  ) => {
    try {
      await answer(id, action);
      if (action === "accept") {
        toast.success(t("You joined {name}'s team", { name: ownerName }));
        // What you can see now depends on the team (a member also takes the
        // team role): open that role's dashboard.
        window.location.assign(roleRoute[role]);
      } else {
        toast.success(t("Request declined"));
      }
    } catch (err) {
      toast.error(t("Could not answer the request"), {
        description: isUserFacingError(err) ? err.message : undefined,
      });
    }
  };

  return (
    <section
      id="team-requests"
      className="mb-6 scroll-mt-24 rounded-2xl border border-primary/30 bg-primary/5 p-5"
      aria-label={t("Team requests")}
    >
      <div className="mb-3 flex items-center gap-2">
        <UserPlus className="h-4 w-4 text-primary" />
        <h2 className="font-display text-lg">
          <T>{"Team requests"}</T>
        </h2>
      </div>
      <ul className="space-y-3">
        {requests.map((request) => (
          <li
            key={request.id}
            className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-sm">
              <span className="font-medium">{request.ownerName}</span>{" "}
              <T>{"invited you to join their team as a"}</T> <T>{ROLE_WORD[request.role]}</T>.
            </p>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
              <Button
                variant="outline"
                className="rounded-full"
                disabled={pendingId === request.id}
                onClick={() => void respond(request.id, "decline", request.ownerName, request.role)}
              >
                <X className="mr-1 h-4 w-4" />
                <T>{"Decline"}</T>
              </Button>
              <Button
                className="rounded-full"
                disabled={pendingId === request.id}
                onClick={() => void respond(request.id, "accept", request.ownerName, request.role)}
              >
                <Check className="mr-1 h-4 w-4" />
                <T>{"Accept"}</T>
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};
