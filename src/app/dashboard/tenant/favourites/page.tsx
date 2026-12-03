"use client";

import { AccountFavourites } from "@/components/favourites/AccountFavourites";
import { tenantNav } from "@/config/dashboardNav";

export default function TenantFavouritesPage() {
  return <AccountFavourites roleName="Tenant" nav={tenantNav} />;
}
