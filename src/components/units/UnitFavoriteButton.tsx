"use client";

import { Heart } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useAccountSavesVersion, useDeviceSaved } from "@/hooks/use-device-saved";
import { useT } from "@/lib/i18n/client";
import { isUserFacingError } from "@/lib/public-error";

interface UnitFavoriteButtonProps {
  unitId: string;
  onChange?: (favourited: boolean) => void;
}

export function UnitFavoriteButton({ unitId, onChange }: UnitFavoriteButtonProps) {
  const t = useT();
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  // Signed out: the heart saves on this device; a tenant's sign-in adds these to the account.
  const accountVersion = useAccountSavesVersion();
  const [deviceSaved, setDeviceSaved] = useDeviceSaved("units", unitId);
  const validUnitId = /^[a-f\d]{24}$/i.test(unitId);
  const [favourited, setFavourited] = useState(false);
  const [loading, setLoading] = useState(Boolean(user));

  useEffect(() => {
    void accountVersion; // fetch again after device saves join the account
    if (!user || !validUnitId) {
      setFavourited(false);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    fetch(`/api/v1/favourites/units/${unitId}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load favourite status");
        if (!cancelled) setFavourited(Boolean(body.data?.favourited));
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(t("Could not load favourite status"), {
            description: isUserFacingError(error) ? error.message : t("Please try again."),
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [unitId, user, validUnitId, accountVersion, t]);

  const toggle = async () => {
    if (!validUnitId) return;
    if (!user) {
      const next = setDeviceSaved(!deviceSaved);
      onChange?.(next);
      if (next) {
        toast.success(t("Unit saved on this device"), {
          description: t("Sign in to keep it on all your devices."),
          action: { label: t("View saved"), onClick: () => router.push("/saved") },
        });
      }
      return;
    }

    const previous = favourited;
    const next = !previous;
    setFavourited(next);
    setLoading(true);
    try {
      const response = await fetch(
        previous ? `/api/v1/favourites/units/${unitId}` : "/api/v1/favourites/units",
        previous
          ? { method: "DELETE" }
          : {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ unitId }),
            },
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not update favourite");
      const savedState = Boolean(body.data?.favourited);
      setFavourited(savedState);
      onChange?.(savedState);
    } catch (error) {
      setFavourited(previous);
      toast.error(t("Could not update favourite"), {
        description: isUserFacingError(error) ? error.message : t("Please try again."),
      });
    } finally {
      setLoading(false);
    }
  };

  if (!validUnitId) return null;
  const shown = user ? favourited : deviceSaved;

  return (
    <Button
      type="button"
      variant="secondary"
      size="icon"
      aria-label={shown ? "Remove unit from favourites" : "Add unit to favourites"}
      aria-pressed={shown}
      disabled={authLoading || loading}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void toggle();
      }}
      className="rounded-full shadow-soft"
    >
      <Heart className={shown ? "fill-current text-destructive" : ""} />
    </Button>
  );
}
