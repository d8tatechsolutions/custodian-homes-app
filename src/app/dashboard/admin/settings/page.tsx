"use client";

import { Bell, Building2, User as UserIcon } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { AccountDetailsForm } from "@/components/account/AccountDetailsForm";
import { DashboardShell } from "@/components/DashboardShell";
import { PaymentMethodsSettings } from "@/components/settings/PaymentMethodsSettings";
import { SupportEmailNote } from "@/components/settings/SupportEmailNote";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { adminNav as nav } from "@/config/dashboardNav";
import { useAuth } from "@/hooks/use-auth";
import { useSettings } from "@/hooks/use-settings";
import { isProfileComplete } from "@/lib/profile-completion";
import { roleLabel } from "@/lib/role-labels";
import type { UserSettings } from "@/lib/schemas";

interface SettingsItem {
  key: keyof Pick<
    UserSettings,
    "emailNotifications" | "smsNotifications" | "marketingEmails" | "moderationReminders"
  >;
  label: string;
  description: string;
}

const notificationItems: SettingsItem[] = [
  {
    key: "emailNotifications",
    label: "Email notifications",
    description: "Rent collection and task summaries by email.",
  },
  {
    key: "smsNotifications",
    label: "SMS notifications",
    description: "Urgent alerts from your caretakers via SMS.",
  },
  {
    key: "marketingEmails",
    label: "Marketing emails",
    description: "Offers and product updates from Custodian Homes.",
  },
  {
    key: "moderationReminders",
    label: "Portfolio alerts",
    description: "Notify me when occupancy, rent or tasks change.",
  },
];

const AdminSettingsPage = () => {
  const { user, signOut, updateProfile } = useAuth();
  const { settings: prefs, update } = useSettings();

  const setPref = async (patch: Partial<UserSettings>) => {
    const okay = await update(patch);
    if (okay) toast.info("Preferences saved");
  };

  return (
    <DashboardShell
      roleName="Owner"
      nav={nav}
      title="Settings"
      subtitle="Manage your account and portfolio preferences."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-6 shadow-soft">
          <div className="flex items-center gap-2">
            <UserIcon className="h-4 w-4 text-primary" />
            <h2 className="font-display text-lg font-semibold">Profile</h2>
          </div>
          <div className="mt-5 flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 font-display text-xl font-semibold text-primary">
              {(user?.name ?? "A").slice(0, 1).toUpperCase()}
            </div>
            <div>
              <p className="font-display text-lg font-semibold">{user?.name ?? "Admin"}</p>
              <p className="text-sm text-muted-foreground">{user?.email}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                User Code <span className="font-mono text-foreground">{user?.userCode || "—"}</span>
              </p>
              <span className="mt-1 inline-block rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium capitalize text-primary">
                {roleLabel(user?.role, user?.staffTitle)}
              </span>
            </div>
          </div>
          <AccountDetailsForm
            user={user}
            onSave={updateProfile}
            onSignOut={signOut}
            isFirstRun={user ? !isProfileComplete(user) : false}
          />
        </section>

        <section className="rounded-2xl border border-border bg-card p-6 shadow-soft">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-primary" />
            <h2 className="font-display text-lg font-semibold">Notifications</h2>
          </div>
          <div className="mt-4 space-y-4">
            {notificationItems.map((item) => (
              <div key={item.key} className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">{item.label}</p>
                  <p className="text-xs text-muted-foreground">{item.description}</p>
                </div>
                <Switch
                  checked={Boolean(prefs?.[item.key])}
                  onCheckedChange={(value) => setPref({ [item.key]: value })}
                />
              </div>
            ))}
            <div className="space-y-1.5 border-t border-border pt-4">
              <div className="text-sm font-medium text-muted-foreground">Language</div>
              <Select
                value={prefs?.language ?? "en"}
                onValueChange={(value) => setPref({ language: value as UserSettings["language"] })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="en">English</SelectItem>
                  <SelectItem value="sw">Kiswahili</SelectItem>
                  <SelectItem value="fr">Français</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </section>
      </div>

      <PaymentMethodsSettings />

      <Link href="/dashboard/admin/portfolio">
        <div className="mt-6 flex items-center gap-3 rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground">
          <Building2 className="h-4 w-4 text-primary" />
          Manage your listings, caretakers and tenants from the Portfolio page.
        </div>
      </Link>

      <SupportEmailNote />
    </DashboardShell>
  );
};

export default AdminSettingsPage;
