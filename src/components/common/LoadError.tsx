import { Building2, Lock } from "lucide-react";
import { T } from "@/components/i18n/T";
import { isNoAccessMessage, isNotAssignedMessage, NO_ACCESS_MESSAGE } from "@/lib/not-assigned";
import { cn } from "@/lib/utils";

function Notice({
  icon: Icon,
  title,
  body,
  className,
}: {
  icon: typeof Building2;
  title: string;
  body: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "rounded-2xl border border-dashed border-border bg-card/50 p-8 text-center",
        className,
      )}
    >
      <Icon className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
      <p className="mt-3 font-display text-lg">
        <T>{title}</T>
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        <T>{body}</T>
      </p>
    </div>
  );
}

/**
 * Shows why a list could not load. A custodian or caretaker who has not been
 * added to a property yet, or who lacks access to this section, gets a calm
 * notice instead of a red error; anything else keeps the error look.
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
    return <Notice icon={Building2} title="No property yet" body={message} className={className} />;
  }
  if (isNoAccessMessage(message)) {
    return (
      <Notice icon={Lock} title="No access yet" body={NO_ACCESS_MESSAGE} className={className} />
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
      <T>{message}</T>
    </div>
  );
};
