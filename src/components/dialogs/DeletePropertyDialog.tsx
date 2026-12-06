"use client";

import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { T } from "@/components/i18n/T";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { type Property, usePropertyMutations } from "@/hooks/use-properties";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface DeletePropertyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  property: Property | null;
  onDeleted?: () => void;
}

export const DeletePropertyDialog = ({
  open,
  onOpenChange,
  property,
  onDeleted,
}: DeletePropertyDialogProps) => {
  const t = useT();
  const { deleteProperty, pending } = usePropertyMutations();

  const handleDelete = async () => {
    if (!property) return;
    try {
      await deleteProperty(property._id);
      toast.success(t("Property deleted"), {
        description: t("{title} was removed from your portfolio.", { title: property.title }),
      });
      onDeleted?.();
      onOpenChange(false);
    } catch (err) {
      const message = isUserFacingError(err) ? err.message : t("Failed to delete property");
      toast.error(t("Could not delete property"), { description: message });
    }
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {property?.title
              ? t("Delete {name}?", { name: property.title })
              : t("Delete this property?")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            <T>
              {
                "This permanently removes the property from your portfolio. Properties that still have tenants assigned cannot be deleted."
              }
            </T>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>
            <T>{"Cancel"}</T>
          </AlertDialogCancel>
          <Button variant="destructive" onClick={handleDelete} disabled={pending}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            <T>{"Delete property"}</T>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
