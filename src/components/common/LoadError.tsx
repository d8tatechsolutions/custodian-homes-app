import { Building2 } from "lucide-react";
import { isNotAssignedMessage } from "@/lib/not-assigned";
import { cn } from "@/lib/utils";

/**
 * Shows why a list could not load. A custodian or caretaker who has not been
 * added to a property yet gets a calm notice instead of a red error; anything
 * else keeps the error look.
 */
export const LoadError = ({
  message,
  className,
}: {
  message: string | null | undefined;
  className?: string;
}) => {
  if (!message) return null;
  if (isNotAssignedMessage(message)) {
    return (
      <div
        role="status"
        className={cn(
          "rounded-2xl border border-dashed border-border bg-card/50 p-8 text-center",
          className,
        )}
      >
        <Building2 className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <p className="mt-3 font-display text-lg">No property yet</p>
        <p className="mt-1 text-sm text-muted-foreground">{message}</p>
      </div>
    );
  }
  return (
    <div
      role="alert"
      className={cn(
        "rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive",
        className,
      )}
    >
      {message}
    </div>
  );
};
