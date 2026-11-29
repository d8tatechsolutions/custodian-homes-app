"use client";

import { toast as sonner } from "sonner";

/**
 * `toast({ title, description, variant })` shown through the app's one toast
 * system (sonner, mounted in the root layout). The older Radix toaster this
 * hook used to feed was never mounted, so these messages did not appear.
 */
export interface ToastInput {
  title?: string;
  description?: string;
  variant?: "default" | "destructive";
}

export function toast({ title, description, variant }: ToastInput): void {
  const show = variant === "destructive" ? sonner.error : sonner.success;
  show(title ?? "", description ? { description } : undefined);
}

export function useToast() {
  return { toast };
}
