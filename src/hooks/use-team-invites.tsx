"use client";

import { useState } from "react";
import { useCaretakerMutations } from "@/hooks/use-caretakers";
import { useCustodianMutations } from "@/hooks/use-custodians";
import { isUserFacingError } from "@/lib/public-error";
import { announceTeamChange } from "@/lib/team-events";

export type TeamInviteRole = "custodian" | "caretaker";

export interface TeamInviteInput {
  role: TeamInviteRole;
  name?: string;
  email?: string;
  phone?: string;
  ownerId?: string;
}

export interface TeamInviteResult {
  linked?: boolean;
  /** A team request was sent to an existing account (it joins once accepted). */
  requested?: boolean;
  /** One-time password for a phone-only account. */
  temporaryPassword?: string;
}

export function useTeamInvites() {
  const { inviteCustodian, pending: custodianPending } = useCustodianMutations();
  const { inviteCaretaker, pending: caretakerPending } = useCaretakerMutations();
  const [error, setError] = useState<string | null>(null);

  const inviteMember = async (input: TeamInviteInput): Promise<TeamInviteResult> => {
    setError(null);
    const { role, ...contact } = input;
    try {
      const result =
        role === "custodian" ? await inviteCustodian(contact) : await inviteCaretaker(contact);
      announceTeamChange();
      return {
        linked: result.linked,
        requested: result.requested,
        temporaryPassword: result.temporaryPassword,
      };
    } catch (err) {
      setError(isUserFacingError(err) ? err.message : "Failed to send invitation");
      throw err;
    }
  };

  return {
    inviteMember,
    pending: custodianPending || caretakerPending,
    error,
  };
}
